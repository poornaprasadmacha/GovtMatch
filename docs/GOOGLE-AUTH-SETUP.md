# Step 3: Google Identity Services Authentication Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project (e.g. `GovtMatch-CEERAS`).
2. Navigate to **APIs & Services → OAuth consent screen**:
   - Choose **External**.
   - App name: `GovtMatch by CEERAS`
   - User support email & developer contact: `support@ceeras.in`
   - Scopes: `openid`, `email`, `profile` (default Google Sign-In scopes).
3. Navigate to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Name: `GovtMatch Web Client`
   - **Authorised JavaScript origins**:
     - Local development: `http://localhost:8788`
     - Production: `https://govtmatch.ceeras.in`
4. Copy the generated **Client ID** (`...apps.googleusercontent.com`) and configure it as `GOOGLE_CLIENT_ID` in `.dev.vars` (local) and Cloudflare Pages environment variables (production).

## Verification Flow
The browser sends the Google ID token credential to `POST /api/auth/google`. Cloudflare verifies the RS256 signature against Google's public JWKS (`https://www.googleapis.com/oauth2/v3/certs`), checks `iss`, `aud`, `exp`, `sub`, and `email_verified`, creates or updates the user in Neon PostgreSQL, and issues an `HttpOnly`, `SameSite=Lax` signed session cookie (`gm_session`) plus CSRF cookie (`gm_csrf`).
