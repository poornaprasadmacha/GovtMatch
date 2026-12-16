# GovtMatch by CEERAS — Neon + Clerk + Resend Setup Guide

Follow these 4 quick steps in order. You do **not** need to run any Google Apps Script or build tools.

---

## Step 1: Create Free Neon PostgreSQL Database
1. Go to [neon.tech](https://neon.tech/) and sign in.
2. Click **New Project**:
   - Name: `govtmatch`
   - Region: **AWS Asia Pacific (Singapore) `ap-southeast-1`** (fastest for India)
   - Click **Create Project**.
3. Copy the **Pooled Connection String** (it contains `-pooler` and starts with `postgresql://` or `postgres://`).
4. *(Optional)* GovtMatch **automatically creates all tables and seeds the ₹49 plan** on the very first visit! If you prefer creating tables manually upfront, open **SQL Editor** in Neon, paste [backend/neon/schema.sql](../backend/neon/schema.sql), and click **Run**.

---

## Step 2: Create Free Clerk Authentication App
1. Go to [clerk.com](https://clerk.com/) and create an application named `GovtMatch by CEERAS`.
2. Choose sign-in methods: **Google**, **Email** (OTP / Password), etc.
3. In Clerk Dashboard → **Configure → Domains / Allowed Origins** (or Paths):
   - Add `https://govtmatch.ceeras.in` as an authorised domain / origin.
4. Go to **API Keys** and copy:
   - `CLERK_PUBLISHABLE_KEY` (`pk_test_...` or `pk_live_...`)
   - `CLERK_SECRET_KEY` (`sk_test_...` or `sk_live_...`)

---

## Step 3: Create Free Resend API Key (for Emails)
1. Go to [resend.com](https://resend.com/) and sign in.
2. Add your domain (`ceeras.in` or `govtmatch.ceeras.in`) under **Domains** and add the DNS records (DKIM/SPF) in Cloudflare DNS.
3. Under **API Keys → Create API Key**, copy the `re_...` key as `RESEND_API_KEY`.

---

## Step 4: Add Variables in Cloudflare Pages & Redeploy
Go to **Cloudflare Dashboard → Workers & Pages → GovtMatch → Settings → Variables and Secrets** (for Production), add these variables:

| Variable Name | Value |
|---|---|
| `DATABASE_URL` | Your Neon **pooled** Postgres string (`postgres://...`) |
| `CLERK_PUBLISHABLE_KEY` | Your Clerk Publishable Key (`pk_...`) |
| `CLERK_SECRET_KEY` | Your Clerk Secret Key (`sk_...`) |
| `RESEND_API_KEY` | Your Resend API key (`re_...`) |
| `SENDER_EMAIL` | `support@ceeras.in` |
| `SUPPORT_EMAIL` | `support@ceeras.in` |
| `SUPER_ADMIN_EMAIL` | Your admin login email (e.g. `support@ceeras.in`) |
| `SESSION_SIGNING_SECRET` | Any random 64-character hex string |
| `RAZORPAY_KEY_ID` | Your Razorpay Key ID (`rzp_test_...` or `rzp_live_...`) |
| `RAZORPAY_KEY_SECRET` | Your Razorpay Secret |
| `RAZORPAY_WEBHOOK_SECRET` | Your Razorpay Webhook Secret |
| `PAYMENT_MODE` | `test` or `live` |
| `APP_URL` | `https://govtmatch.ceeras.in` |

After saving variables in Cloudflare Pages, trigger **Retry deployment** (or push any commit) so Cloudflare applies the new secrets cleanly.

Verify health anytime at: `https://govtmatch.ceeras.in/api/health`
