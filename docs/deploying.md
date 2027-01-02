# Publishing your own copy

You need Node.js 20 or newer and a free Vercel account.

```bash
npm run deploy
```

It signs you in to Vercel, shows which account it is, and waits for you to type `yes`. Then it creates four projects, builds the sites with each other's real addresses, publishes them, and checks the live sites. Run it again after any change.

To check the live sites later:

```bash
npm run check:live -- https://your-countersign.vercel.app https://your-supplier.vercel.app https://your-second-supplier.vercel.app https://your-third-supplier.vercel.app
```

## Turning on the AI chat

Everything except the free conversation works with no AI. For that, there are two setups, and `npm run deploy` picks one each time:

| Your Countersign project on Vercel has | The chat |
|---|---|
| `OTARI_API_KEY`, `CLOUDFLARE_API_TOKEN` with `CLOUDFLARE_ACCOUNT_ID`, or `AI_GATEWAY_API_KEY` | The site pays. Visitors need nothing |
| Neither | Visitors can connect their own AI account in the chat's settings |

To pay for it with an Otari key, run `npm run deploy -- --with-key`. Vercel asks for the key and keeps it in your project. It is never written to this folder. For a Cloudflare account, whose free plan has a daily allowance, run `npm run deploy -- --with-cloudflare`.

The site pays through `api/ai/v1/chat/completions`, with a fixed model, a fixed answer length and a limit per visitor. That limit lives in one server instance, so it slows abuse rather than stopping it. The real cap is the credit on the account.
