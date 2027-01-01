# Publishing your own copy

You need Node.js 20 or newer and a free Vercel account.

```bash
npm run deploy
```

It signs you in to Vercel, shows which account it is, and waits for you to type `yes`. Then it creates two projects, builds both sites with each other's real addresses, publishes them, and checks the live sites. Run it again after any change.

To check the live sites later:

```bash
npm run check:live -- https://your-countersign.vercel.app https://your-supplier.vercel.app
```

## Turning on the AI chat

Visitors never need a key. The site pays, through `api/ai/v1/chat/completions`, with a fixed model, a fixed answer length and a limit per visitor. It uses the first of these that it finds:

1. `OTARI_API_KEY`. Set it with `npm run deploy -- --with-key`.
2. `AI_GATEWAY_API_KEY`.
3. The project's own Vercel identity, which needs no key. Vercel gives each account some free AI credit, and may ask for a card to check who you are. Do not buy credit, so that the free amount stays the most it can ever spend.

Without any of them the chat says it is resting. Everything else, including the quick answers and the supplier's price, still works.

The limit per visitor lives in one server instance, so it slows abuse rather than stopping it. The real cap is the credit on the account.
