import { App } from "aws-cdk-lib";
import { ExercisesStack } from "../lib/stack";

const app = new App();
new ExercisesStack(app, "FootbridgeExercises", {
  // Everything that stores data lives in Canada (Central), Montréal.
  env: { region: "ca-central-1", account: process.env.CDK_DEFAULT_ACCOUNT },
  description: "Footbridge exercise app: video storage, database, API and website (Canada Central)",
});
