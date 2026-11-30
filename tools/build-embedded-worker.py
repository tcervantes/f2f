"""Bundle the Worker with the previously built public/index.html."""

import argparse
import base64
import gzip
import io
import json
import subprocess
import tempfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    tools = Path(__file__).resolve().parent
    app = tools.parent
    html = (app / "public/index.html").read_bytes()
    compressed = io.BytesIO()
    with gzip.GzipFile(fileobj=compressed, mode="wb", compresslevel=9, mtime=0) as stream:
        stream.write(html)
    encoded = base64.b64encode(compressed.getvalue()).decode("ascii")

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        template = (tools / "serve-client.mjs.in").read_text(encoding="utf-8")
        (root / "site.mjs").write_text(template.replace("__GZIP_HTML__", encoded), encoding="utf-8")
        worker = json.dumps(str(app / "service/worker.mjs"))
        entry = f"""import app from {worker};
import {{serveClient}} from './site.mjs';
export {{Room, TurnQuota, GroupRoom, WordLobby}} from {worker};
export default {{fetch(request, env) {{return app.fetch(request, {{...env, ASSETS:{{fetch:serveClient}}}})}}}};
"""
        (root / "entry.mjs").write_text(entry, encoding="utf-8")
        subprocess.run([
            str(app / "node_modules/.bin/esbuild"), str(root / "entry.mjs"),
            "--bundle", "--format=esm", "--platform=browser", "--minify",
            "--external:cloudflare:workers", "--outfile=" + str(args.output),
        ], check=True)


if __name__ == "__main__":
    main()
