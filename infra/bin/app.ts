import { App } from "aws-cdk-lib";
import { ExercisesStack } from "../lib/stack";

const app = new App();
// Target: Canada (Central), ca-central-1. Set "region" in cdk.json (currently a US test deployment, see README).
const region = String(app.node.tryGetContext("region") || "ca-central-1");
new ExercisesStack(app, "FootbridgeExercises", {
  env: { region, account: process.env.CDK_DEFAULT_ACCOUNT },
  description: `Footbridge exercise app: video storage, database, API and website (${region})`,
});
