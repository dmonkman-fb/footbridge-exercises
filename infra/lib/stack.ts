import { randomBytes } from "node:crypto";
import * as path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import * as apigwInt from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as ses from "aws-cdk-lib/aws-ses";

const ROOT = path.join(__dirname, "..", "..");

export class ExercisesStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);
    const ctx = (k: string) => String(this.node.tryGetContext(k) ?? "");
    const domainName = ctx("domainName");
    const certificateArn = ctx("certificateArn");
    const appUrl = domainName ? `https://${domainName}` : "";

    // ---------- client videos (private, encrypted, Canada) ----------
    const videos = new s3.Bucket(this, "Videos", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: RemovalPolicy.RETAIN,
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET],
        allowedOrigins: [appUrl || "https://*.cloudfront.net"],
        allowedHeaders: ["content-type"],
        maxAge: 3600,
      }],
      lifecycleRules: [
        // Client videos are deleted 1 year after upload unless marked "Keep" (tag retention=keep).
        { id: "client-videos-1y", prefix: "clients/", tagFilters: { retention: "standard" }, expiration: Duration.days(366) },
        { id: "transcripts-30d", prefix: "transcripts/", expiration: Duration.days(30) },
        { id: "abort-uploads", abortIncompleteMultipartUploadAfter: Duration.days(2) },
      ],
    });

    // ---------- database ----------
    const table = new dynamodb.Table(this, "Data", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---------- email (Amazon SES) ----------
    const emailDomain = ctx("emailDomain");
    const identity = new ses.EmailIdentity(this, "EmailDomain", { identity: ses.Identity.domain(emailDomain) });
    // Lets sign-in emails work before the domain's DNS records are added: AWS emails a confirmation link to this address.
    new ses.EmailIdentity(this, "AdminEmail", { identity: ses.Identity.email(ctx("fromEmail")) });

    // ---------- API ----------
    const originSecret = randomBytes(24).toString("hex"); // rotates on each deploy; only CloudFront knows it
    const fn = new nodejs.NodejsFunction(this, "Api", {
      entry: path.join(ROOT, "api", "src", "lambda.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 1024,
      timeout: Duration.seconds(29),
      logGroup: new logs.LogGroup(this, "ApiLogs", { retention: logs.RetentionDays.THREE_MONTHS, removalPolicy: RemovalPolicy.DESTROY }),
      bundling: { format: nodejs.OutputFormat.ESM, target: "node22", minify: true, sourceMap: false,
        banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
      environment: {
        APP_MODE: "aws",
        TABLE_NAME: table.tableName,
        BUCKET_NAME: videos.bucketName,
        APP_URL: appUrl,
        ADMIN_EMAIL: ctx("adminEmail"),
        FROM_EMAIL: ctx("fromEmail"),
        CLINIC_NAME: ctx("clinicName"),
        THERAPIST_NAME: ctx("therapistName"),
        ORIGIN_VERIFY: originSecret,
        CLAUDE_ENABLED: "on",
        APP_BANNER: ctx("testBanner"),
      },
    });
    table.grantReadWriteData(fn);
    videos.grantReadWrite(fn);
    videos.grantDelete(fn);
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["s3:PutObjectTagging"], resources: [videos.arnForObjects("*")] }));
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"], resources: ["*"] }));
    fn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ses:SendEmail", "ses:SendRawEmail"],
      resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`],
    }));
    // Claude in Amazon Bedrock (exercise extraction from transcript text only).
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ["bedrock-mantle:CreateInference"], resources: ["*"] }));

    const api = new apigw.HttpApi(this, "HttpApi", {
      defaultIntegration: new apigwInt.HttpLambdaIntegration("ApiIntegration", fn),
    });

    // ---------- website ----------
    const site = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // Single-page app: send non-file paths to index.html.
    const spaRewrite = new cloudfront.Function(this, "SpaRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`function handler(event) {
  var r = event.request;
  if (!r.uri.includes('.')) r.uri = '/index.html';
  return r;
}`),
    });
    // Tells the API which address the app was opened at (used for links in emails).
    const apiHost = new cloudfront.Function(this, "ApiHost", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`function handler(event) {
  var r = event.request;
  r.headers['x-app-host'] = { value: r.headers.host.value };
  return r;
}`),
    });

    const apiDomain = `${api.apiId}.execute-api.${this.region}.amazonaws.com`;
    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, "Security", {
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: false, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER, override: true },
      },
    });

    const distribution = new cloudfront.Distribution(this, "Web", {
      comment: "Footbridge exercises",
      // North America edge locations only.
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultRootObject: "index.html",
      domainNames: domainName ? [domainName] : undefined,
      certificate: certificateArn ? acm.Certificate.fromCertificateArn(this, "Cert", certificateArn) : undefined,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(apiDomain, { customHeaders: { "x-origin-verify": originSecret } }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: securityHeaders,
          functionAssociations: [{ function: apiHost, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
        },
      },
    });

    new s3deploy.BucketDeployment(this, "DeploySite", {
      sources: [s3deploy.Source.asset(path.join(ROOT, "web", "dist"))],
      destinationBucket: site,
      distribution,
      distributionPaths: ["/*"],
    });

    new CfnOutput(this, "AppUrl", { value: appUrl || `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, "CloudFrontDomain", { value: distribution.distributionDomainName, description: "Point your custom domain's CNAME here" });
    new CfnOutput(this, "VideoBucket", { value: videos.bucketName });
    identity.dkimRecords.forEach((r, i) =>
      new CfnOutput(this, `DkimRecord${i + 1}`, { value: `${r.name}  CNAME  ${r.value}`, description: "Add this DNS record so emails can be sent from your domain" }));
  }
}
