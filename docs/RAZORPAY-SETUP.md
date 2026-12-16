# Step 5: Razorpay INR 49/Year Membership Setup

1. Create and verify your Razorpay merchant account.
2. Start in **Test Mode** (`PAYMENT_MODE=test`) and generate Test API Keys (`rzp_test_...` Key ID and Key Secret) under **Account & Settings → API Keys**.
3. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in Cloudflare Pages secrets.
4. Configure **Webhooks** under **Account & Settings → Webhooks**:
   - **Webhook URL**: `https://govtmatch.ceeras.in/api/webhooks/razorpay`
   - **Secret**: Strong random secret matching Cloudflare's `RAZORPAY_WEBHOOK_SECRET`.
   - **Active Events**: `payment.captured`, `order.paid`, `refund.created`, `refund.processed`.
5. How verification works:
   - `POST /api/payments/create-order` looks up `PLAN_ANNUAL_49` (`price_paise = 4900`) from Google Sheets—never trusting frontend amounts—and creates a Razorpay Order.
   - `POST /api/payments/verify` checks the HMAC-SHA256 signature AND fetches the payment directly from Razorpay's `/v1/payments/:id` API to confirm `status === 'captured'` and `amount === 4900`.
   - `POST /api/webhooks/razorpay` verifies `X-Razorpay-Signature` against the raw request body, deduplicates via `PaymentEvents`, and activates or extends the annual membership idempotently (with Feb 29 leap-year handling).
6. When ready for launch, switch Razorpay dashboard to **Live Mode**, update live `rzp_live_...` keys and live webhook secret in Cloudflare, and set `PAYMENT_MODE=live`.
