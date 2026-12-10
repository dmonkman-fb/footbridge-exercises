# Setting up Footbridge Exercises

You do this once, about 45 minutes in total, mostly waiting for AWS. Claude does the building and configuration. You create the accounts and click a few buttons that need your identity.

## 1. GitHub (where the code lives) — 5 min

1. Go to <https://github.com/signup> and create a free account.
2. Click **+** (top right) → **New repository**.
   - Name: `footbridge-exercises`
   - Choose **Private**
   - Don't add a README or anything else
   - Click **Create repository**
3. Tell Claude your GitHub username. Claude will upload the code.

## 2. AWS (where the app runs, in Canada) — 15 min

1. Go to <https://aws.amazon.com> → **Create an AWS account**. Use a clinic email address. A credit card is required. Choose the **Basic (free)** support plan.
2. Sign in to the console. In the top right, set the region to **Canada (Central)**.
3. **Turn on two-step sign-in (MFA):** type **IAM** in the search bar at the top of the console and open it. On the IAM dashboard, look for **Security recommendations** and click **Add MFA** next to "root user". Choose **Authenticator app** (or **Passkey**) and follow the prompts. Alternatively, click your account name (top right) → **Security credentials** → **Multi-factor authentication (MFA)** → **Assign MFA device**.
4. **Spending alert:** search for **Budgets** → **Create budget** → **Use a template** → **Monthly cost budget**. Enter $10 and your email address. AWS will email you if the bill heads past $10.

## 3. Let GitHub deploy to AWS — 5 min

This gives GitHub a narrowly scoped permission to update the app. No passwords or keys are copied anywhere.

1. In the AWS console (region **Canada (Central)**), search for **CloudFormation** → **Create stack** → **With new resources**.
2. Choose **Upload a template file**. Upload `bootstrap/github-deploy-role.yaml` from the repository (Claude can send you this file).
3. Stack name: `footbridge-github-access`. GitHubOwner: your GitHub username. Leave the rest as is.
4. Click **Next** twice. Tick **I acknowledge that AWS CloudFormation might create IAM resources**. Click **Submit**.
5. When the status shows **CREATE_COMPLETE**, open the **Outputs** tab and copy **DeployRoleArn**. It looks like `arn:aws:iam::123456789012:role/footbridge-github-deploy`.
6. In GitHub, open your repository → **Settings** → **Secrets and variables** → **Actions** → **Variables** tab → **New repository variable**.
   - Name: `AWS_DEPLOY_ROLE_ARN`
   - Value: the ARN you copied
7. Go to the repository's **Actions** tab → **Test and deploy** → **Run workflow**. The first deploy takes about 10 minutes.
8. When it finishes, open the run's **Deploy** step. At the bottom it shows **AppUrl** (your app's address) and three **DkimRecord** lines. Send those to Claude, or keep them for step 5.

## 4. Turn on the AI model — 2 min

1. In the AWS console, search for **Amazon Bedrock** → **Model access** (region **Canada (Central)**).
2. If **Claude Opus 5.5** isn't already available, request access. If AWS asks for a use case, write: "Turning a physiotherapist's spoken exercise instructions into written home-exercise cards."

If the AI step isn't available, the app still works. It uses a simpler built-in reader to fill in the numbers, and you check them as usual.

## 5. Email sending from dmonkman@footbridgeclinic.com — 10 min, then up to 1 day

1. **DNS records:** whoever manages footbridgeclinic.com (your WordPress host, domain registrar or web person) needs to add the three **CNAME** records from step 3.8. These prove the emails really come from your clinic, so they don't land in spam. They don't affect your website or your current email.
2. **Production access:** new AWS accounts can only send email to addresses on their own domain. In the AWS console, search for **Amazon SES** → **Account dashboard** → **Request production access**. Fill it in as:
   - Mail type: **Transactional**
   - Website URL: your clinic website
   - Use case: "A physiotherapy clinic sends each patient their own home exercise program after an appointment, plus sign-in links. Roughly 20–60 emails per week, only to patients who gave us their email address. No marketing."

   AWS usually approves this within a day. Until then you can still sign in and test the app by sending programs to a `@footbridgeclinic.com` address.

## 6. Put the app on your iPhone — 1 min

1. Open the **AppUrl** in **Safari** on your iPhone.
2. Tap **Share** → **Add to Home Screen**.
3. Open it from the home screen. Sign in with `dmonkman@footbridgeclinic.com` and tap the link in the email. You stay signed in for 30 days.
4. When asked, allow camera and microphone access.

## 7. First real test (please do this before using it with clients)

1. Add yourself as a client, using your own email address.
2. Film one exercise, speaking as you normally would.
3. Check that the fields fill in, then send it to yourself. Open the email on your phone and play the video.
4. Try the **Copy** button for Jane.

## Optional later: a nicer address

The app can use an address like `exercises.footbridgeclinic.com` instead of the long AWS address. This needs one more DNS record and a certificate. Claude will guide you when you're ready.

## What it costs

Roughly US$2–6 per month at 10–20 clients a week: speech-to-text, AI, video storage, database and email. The budget alert from step 2.4 warns you before it gets anywhere near $10.
