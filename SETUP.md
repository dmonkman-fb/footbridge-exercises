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

## 3. Put the app into AWS (deploy) — 15 min

Your AWS account uses AWS's newer "projects" setup. It only lets you, signed in yourself, create things, so we deploy from AWS's built-in terminal, **CloudShell**.

1. Get the deploy bundle. Claude can send you `footbridge-deploy.zip`, or open your GitHub repository → **Actions** → the latest green **Test and deploy** run → **Artifacts** → **deploy-bundle**.
2. In the AWS console, click the **CloudShell** icon (a small `>_` box, top right). Wait for the terminal to open.
3. In CloudShell: **Actions** → **Upload file** → choose the zip. If you downloaded it from GitHub, it's called `deploy-bundle.zip`.
4. Type these two lines, pressing Enter after each:
   ```
   unzip -o footbridge-deploy.zip
   bash footbridge-deploy/deploy.sh
   ```
   (For the GitHub download, use `unzip -o deploy-bundle.zip -d footbridge-deploy` instead of the first line.)
5. The first deploy takes about 10–15 minutes. At the end it prints **AppUrl** and three **DkimRecord** lines. Copy them to Claude.

To update the app later, repeat with the newest bundle.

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
