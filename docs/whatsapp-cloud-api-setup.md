# WhatsApp Cloud API Setup

Guide to setting up WhatsApp Business Cloud API for the shared ClawBot pattern — a single WhatsApp Business number serving all StartClaw users.

## Prerequisites

- Facebook Business account (business.facebook.com)
- Meta Developer account (developers.facebook.com)
- A phone number NOT already registered with WhatsApp (personal or business)
- SSL-enabled domain for webhooks (api.startclaw.ai)

## Step 1: Create a Meta App

1. Go to https://developers.facebook.com/apps
2. Click **Create App** → **Other** → **Business** type
3. Name: `StartClaw ClawBot` (or similar)
4. Select your Business Account
5. After creation, go to **Add Products** → **WhatsApp** → **Set Up**

## Step 2: Configure WhatsApp Business

1. In the app dashboard, go to **WhatsApp** → **Getting Started**
2. Meta provides a **test phone number** and **Phone Number ID** — note these
3. To use a real number:
   - Go to **WhatsApp** → **Configuration** → **Phone Numbers**
   - Click **Add Phone Number**
   - Enter a number NOT registered with any WhatsApp account
   - Verify via SMS or voice call
   - You now have a **Phone Number ID** and **WhatsApp Business Account ID**

## Step 3: Generate a Permanent Access Token

The temporary token from the dashboard expires in 24h. For production:

1. Go to **Business Settings** → **System Users**
2. Create a System User with **Admin** role
3. Click **Generate Token** → select your WhatsApp app
4. Grant permissions:
   - `whatsapp_business_management`
   - `whatsapp_business_messaging`
5. Copy the **permanent token** — this is your `WHATSAPP_ACCESS_TOKEN`

## Step 4: Configure Webhooks

1. In the app dashboard: **WhatsApp** → **Configuration** → **Webhooks**
2. Set **Callback URL**: `https://api.startclaw.ai/api/whatsapp/webhook`
3. Set **Verify Token**: generate a random string (this is your `WHATSAPP_VERIFY_TOKEN`)
4. Click **Verify and Save**
5. Subscribe to these webhook fields:
   - `messages` (incoming messages)
   - `message_deliveries` (delivery receipts, optional)

## Step 5: Environment Variables

Add to `services/api/.env` (local) and `/opt/startclaw/services/api/.env` (production):

```env
# WhatsApp Cloud API (shared ClawBot)
WHATSAPP_ACCESS_TOKEN=EAAxxxxxxx...     # Permanent system user token from Step 3
WHATSAPP_PHONE_NUMBER_ID=123456789      # From Step 2
WHATSAPP_VERIFY_TOKEN=random-string     # From Step 4
WHATSAPP_APP_SECRET=abc123...           # App Settings → Basic → App Secret (for webhook signature validation)
WHATSAPP_BUSINESS_ACCOUNT_ID=987654321  # From Step 2
```

For the frontend (Embedded Signup OAuth flow — optional):

```env
VITE_WHATSAPP_APP_ID=123456789          # Meta App ID
VITE_WHATSAPP_CONFIG_ID=config-id       # From Embedded Signup setup
```

## Step 6: ZeroClaw Config

The shared bot's `config.toml` needs a WhatsApp channel section. Update `zeroclaw-config.service.ts` to generate:

```toml
[channels_config.whatsapp]
access_token = "EAAxxxxxxx..."
phone_number_id = "123456789"
verify_token = "random-string"
app_secret = "abc123..."
allowed_numbers = ["*"]  # Allow all users (shared bot mode)
```

## Key Constraints

### 24-Hour Messaging Window

WhatsApp enforces a **24-hour customer service window**:
- You can only send free-form messages within 24 hours of the user's last message
- After 24h, you must use **pre-approved Message Templates** ($0.005–$0.08 per message depending on region)
- **Impact on cron jobs**: Cron delivery via WhatsApp will fail silently if outside the 24h window unless templates are configured

### Rate Limits

| Tier | Messages/day | How to reach |
|------|-------------|--------------|
| Unverified | 250 | Default |
| Tier 1 | 1,000 | Verify business |
| Tier 2 | 10,000 | Send 500+ quality messages |
| Tier 3 | 100,000 | Send 2,000+ quality messages |
| Unlimited | No limit | Sustained quality |

### Message Formatting

WhatsApp supports limited formatting:
- `*bold*`, `_italic_`, `~strikethrough~`, `` `code` ``
- No markdown headers, links, or tables
- No inline buttons (only Quick Reply buttons via templates)
- Max message length: 4,096 characters

### Media Support

- Images: JPEG, PNG (max 5MB)
- Audio: AAC, MP3, OGG (max 16MB)
- Documents: PDF, DOC, etc. (max 100MB)
- Video: MP4 (max 16MB)

## Shared Bot Architecture

```
User sends WhatsApp message to +1-XXX-XXX-XXXX
  → Meta servers POST to /api/whatsapp/webhook
  → Forwarded to ZeroClaw shared-bot container
  → Redis external_auth: phone_number → user profile
  → Per-user isolation (memory, cron, composio via sender_id)
  → ZeroClaw replies via Graph API
  → Meta delivers to user's WhatsApp
```

### Pairing Flow

Unlike Telegram (which uses `/start` + pairing code), WhatsApp pairing:

1. User clicks `https://wa.me/1XXXXXXXXXX?text=START` from the dashboard
2. Opens WhatsApp with pre-filled "START" message
3. ClawBot receives the message, checks Redis for existing pairing
4. If no pairing exists, responds with a 6-digit pairing code
5. User enters the code on the StartClaw dashboard
6. API creates a `WhatsAppPairing` record (phone_number → user_id)
7. Subsequent messages are routed to the user's context

### User Identification

- **Telegram**: `chat_id` (numeric, stable)
- **WhatsApp**: phone number in E.164 format (`+1234567890`, stable)

Both map to `sender_id` in ZeroClaw's channel abstraction.

## Cost Estimate

| Component | Cost |
|-----------|------|
| WhatsApp Business API | Free (Cloud API hosted by Meta) |
| Conversation-based pricing | $0.005–$0.08 per 24h conversation window |
| Message Templates (outside 24h) | $0.005–$0.08 per template message |
| Phone number | Free (use existing or virtual number) |

Meta charges per **conversation** (24h window), not per message. A user sending 50 messages in one session = 1 conversation.

## Testing

1. Use the **test phone number** from the Meta dashboard (no verification needed)
2. Add your personal number to the **allowed test numbers** list
3. Send a message to the test number
4. Check ZeroClaw container logs: `docker logs shared-bot -f`

## Production Checklist

- [ ] Real phone number registered and verified
- [ ] System user token generated (permanent, not temporary)
- [ ] Webhook URL configured and verified
- [ ] App Secret set for webhook signature validation
- [ ] Business verified in Meta Business Manager (for Tier 1+ rate limits)
- [ ] Environment variables set in production `.env`
- [ ] ZeroClaw config generation updated for WhatsApp channel
- [ ] Pairing flow implemented (wa.me link → code → dashboard)
- [ ] 24h window handling for cron job delivery
- [ ] WhatsApp platform uncommented in frontend deploy form
