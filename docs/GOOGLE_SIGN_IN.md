# Sign in with Google: setup

"Continue with Google" lets **customers** sign up and sign in with their Google account. Staff (admins,
representatives, practitioners) always sign in with email, password and two-step codes. How it works and why is
in docs/AUTH.md ("Sign in with Google").

It is **optional**. Without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` the button is simply not shown, so the
site works without it (locally and at launch).

## What you need

- A Google account that will own the setup (ideally a SOMATRIX work account, not a personal one).
- The site address: `http://localhost:3000` on your computer, and later the real address, for example
  `https://www.somatrix.in` (NEEDS CONFIRMATION: the real domain).

## Step by step (about 10 minutes)

Google renames these menus from time to time. If a name differs, look for the closest match.

1. Open <https://console.cloud.google.com> and sign in.
2. **Create a project.** Click the project picker at the top left, then **New project**. Name it `SOMATRIX` and
   click **Create**. Make sure the new project is selected in the picker.
3. **Open Google Auth Platform.** In the search bar at the top type `Google Auth Platform` and open it. If it asks
   you to get started, click **Get started**.
4. **Branding** (what people see on Google's screen):
   - App name: `SOMATRIX`
   - User support email: your SOMATRIX support email
   - App home page: your site address; privacy policy link: `<site address>/privacy`; terms: leave empty for now
   - Authorised domains: your real domain (for example `somatrix.in`). Not needed for localhost.
   - Developer contact email: your email. Click **Save**.
5. **Audience**: choose **External** (customers have ordinary Google accounts).
   - While it says **Testing**, only the Google accounts you add under **Test users** can sign in. Add your own
     Gmail address there to try it locally.
   - Before launch, click **Publish app** so every customer can use it. SOMATRIX only asks for name and email
     (`openid`, `email`, `profile`), which Google treats as basic access, so no long review is expected; Google may
     still ask you to verify the brand (the domain and logo).
6. **Data access**: you do not need to add anything. The app asks only for `openid`, `email` and `profile`.
7. **Clients** → **Create client**:
   - Application type: **Web application**
   - Name: `SOMATRIX local` (make a second one later called `SOMATRIX production`)
   - **Authorised JavaScript origins**: leave empty (not needed).
   - **Authorised redirect URIs** → **Add URI**, and type exactly:
     - on your computer: `http://localhost:3000/login/google`
     - for the live site (in the production client): `https://<your domain>/login/google`
     - for staging, if you have one: `https://<staging domain>/login/google`
   - Click **Create**.
8. **Copy the two values** shown straight away: the **Client ID** (ends in `.apps.googleusercontent.com`) and the
   **Client secret** (starts with `GOCSPX-`). Google may not show the secret again, so download the JSON or copy it
   now. If you lose it, add a new secret on the client's page and delete the old one.

The redirect URI must match **exactly**: same `http` or `https`, same host, same port, path `/login/google`, no
slash at the end. If it does not, Google shows "Error 400: redirect_uri_mismatch".

## Put the values in the app

On your computer, in `.env.local` (never commit this file):

```
GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxxxxxxxxxxxxxxxxxx
```

Restart the app (`npm run dev`, or `npm run build` then `npm start`). The sign-in page and the "Create a customer
account" page now show **Continue with Google**.

On the host (staging and production), add the same two variables in the host's environment settings, using the
production client's values. `GOOGLE_CLIENT_SECRET` is a secret: each stage gets its own client and secret
(`npm run check:env` treats it like the other secrets). Set both or neither, or the app refuses to start.

## Try it

1. Open `http://localhost:3000/login` and click **Continue with Google**.
2. Choose your Google account (it must be a test user while the app is in Testing).
3. First time: you see "Finish creating your account". Check your name, add your mobile if you like, tick the
   privacy notice box and click **Create account**. You land on your account page.
4. Sign out and click **Continue with Google** again: you go straight to your account.
5. On **Sign-in and security** you can see that Google is connected.

## If something goes wrong

| What you see                              | What to do                                                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No Google button                          | Both variables are not set, or the app was not restarted.                                                                                                                   |
| Error 400: redirect_uri_mismatch          | Add the exact `<APP_URL>/login/google` to the client's Authorised redirect URIs. APP_URL must match the address in the browser (`localhost` and `127.0.0.1` are different). |
| Error 403: access_denied (app in Testing) | Add the Google account under Audience → Test users, or publish the app.                                                                                                     |
| "We could not sign you in with Google"    | Usually a wrong client secret. Copy it again. The server log shows only a reference id.                                                                                     |
| "Staff accounts sign in with … password"  | Expected: staff cannot use Google.                                                                                                                                          |
| "That Google sign-in took too long"       | The sign-in was started more than 10 minutes ago or in another browser. Try again.                                                                                          |
