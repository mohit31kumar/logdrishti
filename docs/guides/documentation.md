# Contribute to the documentation

The canonical guides are Markdown in the repository's `docs/` directory, SDK READMEs and changelog. The public GitHub Pages site is generated from an explicit allowlist; runtime configuration, provider secrets and unrelated repository files are not published.

## Build locally

Install Python 3.10+ and Pandoc 3.x (from your OS package manager or [Pandoc](https://pandoc.org/installing.html)). No additional frontend dependencies or Docker are required.

```bash
python3 scripts/build-docs.py
python3 -m http.server 8000 --directory website/dist
```

The site opens at [http://localhost:8000](http://localhost:8000). The generated `website/dist` directory is ignored by Git. The builder verifies internal links and anchors before reporting success.

## Update content

Edit the applicable Markdown guide. To add a new page, register its source path, output route, title and summary in `website/navigation.json`. Update the site's navigation and internal links together. Run the build, then check the rendered page at desktop and mobile sizes. Include only public technical information and placeholder secrets.

## Publishing

The [Pages workflow](https://github.com/mohit31kumar/logdrishti/actions/workflows/docs-pages.yml) builds and validates on pull requests. After a push to protected `main`, it deploys the checked static output through GitHub Pages. It can also be dispatched manually on `main`. This workflow neither publishes SDKs nor deploys the application dashboard or API.

Only the generated documentation files are uploaded. Deployment uses GitHub's Pages permissions and OIDC; no personal access token is needed. Repository Settings → Pages must have GitHub Actions selected as the publishing source.
