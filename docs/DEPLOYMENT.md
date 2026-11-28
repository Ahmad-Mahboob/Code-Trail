# Deployment and repository release

CodeTrail's public repository already exists at [github.com/Ahmad-Mahboob/Code-Trail](https://github.com/Ahmad-Mahboob/Code-Trail), and the dashboard's public URL supplied by the team is [dashboard-psi-six-80.vercel.app](https://dashboard-psi-six-80.vercel.app/). The extension runs in VS Code; Vercel hosts only the static React instructor dashboard. This repository does not contain a backend.

The local Git remote is `origin` and points to the same GitHub repository. The current production branch is `main`. Do not create a replacement GitHub repository or Vercel project unless the team identifies a concrete configuration issue.

## Existing Vercel project settings

The app is in `apps/dashboard/`, has its own `package.json` and `package-lock.json`, and is built with Vite. `apps/dashboard/vite.config.ts` sets `base: './'` for relative production assets. The dashboard does not use browser-history routing, so it does not need a rewrite for deep links.

Expected Vercel settings:

| Setting | Value |
|---|---|
| Root Directory | `apps/dashboard` |
| Framework Preset | Vite |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Environment Variables | None |

The dashboard requires no backend URL, external runtime API, secret, or environment variable. It imports a report selected by the user in the browser and does not upload it.

The project configuration above matches the repository. The given production URL could not be independently fetched by the current verification environment, so the team still needs to test the live site in a fresh/incognito browser and confirm the production deployment is healthy.

## Production verification checklist

1. Open the Vercel URL in a private/incognito window with no team login session.
2. Confirm the welcome page loads without a blank screen or browser-console errors.
3. Click **Try Sample Report**; verify the overview opens.
4. Open **Development timeline**; try event filters and indicator evidence.
5. Open **Snapshots** and compare two versions.
6. Close the sample and import a synthetic or authorized exported CodeTrail JSON report.
7. Try malformed JSON or a non-report JSON file and confirm a readable validation error appears.
8. Refresh the page and verify it loads again. Notes/status are browser-local and should not be expected to sync between browsers.
9. Save the tested URL and date with the team's submission records.

Do not use a real student's report during public demonstration unless the team has permission. The bundled sample reports are fabricated.

## Future automatic deployments

Vercel is connected to the GitHub repository per the team's project setup. When changes are pushed to the branch configured as Production Branch, Vercel should build and deploy them; pull-request previews depend on the Vercel project's Git settings. After each push, confirm the deployment build succeeds and open the generated URL. Do not assume a deployment is healthy solely because a local build passed.

For dashboard changes, run from the repo root:

```powershell
npm ci --prefix apps/dashboard
npm run dashboard:build
npm run dashboard:test
```

Vercel's dashboard-specific install/build process also works from `apps/dashboard`:

```powershell
npm ci
npm run build
```

## Troubleshooting

- **No `package.json` found:** set the Vercel Root Directory to `apps/dashboard`.
- **Missing Node type definitions during build:** ensure the deployment uses the committed dashboard `package-lock.json`, which includes `@types/node`, then redeploy.
- **Blank page or missing assets:** confirm the output directory is `dist`, the build runs from the dashboard root, and inspect browser network/console errors.
- **Report rejected:** import a CodeTrail schema version 1 `.json` report; malformed, incompatible, or over-100-MB files are rejected.
- **Build passes but the page is unavailable:** inspect the Vercel deployment status/logs and test the URL in a fresh browser session.

Do not put secrets in `VITE_*` variables because Vite embeds those values in client-side assets. No environment variables are currently needed.
