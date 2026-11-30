# Embedded Worker build

The Worker can serve the client HTML from its own module. Build the client using Node.js and the pinned npm dependencies. Then run the bundler with Python 3 and choose an output path for the module.

```sh
npm ci
APP_ORIGIN=https://chat.example.org npm run check
python3 tools/build-embedded-worker.py /tmp/bundle.mjs
```

Use the public origin of your deployment for `APP_ORIGIN` and set any optional operator details before building the client. The bundler embeds the generated `public/index.html`, preserves the Worker exports for its Durable Object bindings, and serves the HTML with the same security headers as the Static Assets version.

Use your own Cloudflare Worker configuration with the generated module as the entry point. Preserve the Durable Object class names, bindings and migration order from [the example configuration](../service/wrangler.toml). The embedded module supplies its own asset handler, so omit the Static Assets binding and directory settings. Keep provider credentials in Worker secrets.
