# GitHub and Vercel deployment

This guide prepares a public source repository and a static deployment of the React instructor dashboard. The extension remains a VS Code extension and is not deployed to Vercel. No repository has been published and no production deployment URL exists yet.

## Before publishing

1. Review the root README and this documentation with the team. Confirm the registered hackathon track and official dates/rules.
2. Confirm that no real student reports, private source files, credentials, or local recordings are in the project. Keep only fabricated fixtures.
3. Create a new **public** GitHub repository in the team's account. Do not initialize it with a README, license, or gitignore because this project already has those files and no license has been approved.
4. In the local repository, review `git status --short`, inspect the files, and stage only the intended release content. This task does not create commits or push.

From the project root, after reviewing the staged contents, the team can use:

```powershell
git add .
git status --short
git diff --cached --stat
git diff --cached
git commit -m "feat: prepare CodeTrail hackathon submission"
git branch -M main
git remote add origin https://github.com/<TEAM>/<REPOSITORY>.git
git push -u origin main
```

Replace placeholders with the URL shown by GitHub. Because this local repository currently has no commits or remotes, the team should review the initial commit carefully. Do not stage real exported reports or student assignment folders.

## Create the Vercel project

The dashboard is in `apps/dashboard/`, has its own `package-lock.json`, uses Vite, and builds a static `dist/` directory. It has no API/backend dependency, no required environment variables, and uses relative assets (`base: './'`). It does not use browser-history routing, so no SPA rewrite is needed.

1. Sign in to Vercel with the GitHub account that can access the public repository.
2. Choose **Add New → Project**, then import the CodeTrail repository.
3. Set **Root Directory** to `apps/dashboard` and enable the option to include that directory in the deployment scope if shown.
4. Select **Vite** as the framework preset.
5. Use these project settings:

   | Setting | Value |
   |---|---|
   | Install Command | `npm ci` |
   | Build Command | `npm run build` |
   | Output Directory | `dist` |
   | Environment Variables | None |

6. Deploy. Vercel should install from `apps/dashboard/package-lock.json`, run its TypeScript check and Vite production build, then publish `apps/dashboard/dist`.
7. Open the deployment URL in a private/fresh browser window. Verify the page loads, click **Try Sample Report**, navigate through overview/timeline/snapshots, then return and import a report. Also try an invalid JSON file and confirm a readable error appears.
8. Share the URL only after the production deployment has completed and the above checks work.

## Vercel CLI alternative

After installing/authenticating with the Vercel CLI on the team's machine, run it from the dashboard directory and follow its prompts:

```powershell
cd apps/dashboard
vercel
```

For a production deployment, after verifying the linked project and production branch:

```powershell
vercel --prod
```

The Vercel CLI is an optional external deployment tool; it is not an application dependency.

## Future updates and previews

When the Vercel project is connected to GitHub, pushes to its configured production branch trigger a deployment. Pull requests/branches can receive preview deployments if enabled by the project's Vercel Git settings. Review a preview before merging/promoting changes. Dashboard edits should pass the dashboard tests and production build locally first.

## Troubleshooting

- **No `package.json` found:** check that Vercel Root Directory is `apps/dashboard`.
- **Install/build cannot find packages:** confirm the root is correct and the dashboard lockfile is committed; use `npm ci`.
- **Build fails on type checks:** run `npm run build` from `apps/dashboard` locally and fix the reported TypeScript or Vite issue.
- **Blank page after deploy:** inspect browser console/network requests; confirm output directory is `dist` and project is built from `apps/dashboard`.
- **Imported report rejected:** use a CodeTrail schema version 1 JSON export; reports over 100 MB and malformed/incompatible reports are rejected.
- **Report content concern:** the dashboard reads the user-selected file in the browser and this source has no report upload API. Do not upload sensitive reports to public demo hosting or share a real report publicly; use the bundled synthetic data for judges.

Never place secrets in `VITE_*` variables: Vite embeds client-side variables in downloadable browser code. No environment variables are currently required.
