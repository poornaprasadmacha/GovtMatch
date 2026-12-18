# Razorpay Setup

GovtMatch stores checkout and membership records in Neon PostgreSQL. It does not use Google Sheets for payment records.

## Configure test mode

1. Create Razorpay test API keys.
2. In Cloudflare Pages (or local `.dev.vars`), set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `PAYMENT_MODE=test`.
3. Configure a Razorpay webhook with URL `https://<your-site>/api/webhooks/razorpay` and set the same webhook signing secret as `RAZORPAY_WEBHOOK_SECRET`.
4. Subscribe to `payment.captured`, `order.paid`, `refund.created`, and `refund.processed` events.
5. Ensure a valid Neon `DATABASE_URL` is configured before creating a checkout order.

## Payment flow

- `POST /api/payments/create-order` loads the active plan price from Neon and saves the Razorpay order against the authenticated user.
- `POST /api/payments/verify` verifies the client checkout signature and confirms the payment with Razorpay.
- `POST /api/webhooks/razorpay` verifies the webhook signature against the raw request body. Events are recorded as in progress, failed actions remain retryable, and successful payment activation is safe to replay.

Use test credentials until checkout and webhook delivery have been confirmed. For launch, replace them with live-mode credentials and set `PAYMENT_MODE=live`.
