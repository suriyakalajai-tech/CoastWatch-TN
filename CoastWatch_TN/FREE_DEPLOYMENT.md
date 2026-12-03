# Free online deployment

## Recommended: Render Free Web Service

The application is full-stack: Python serves the HTML pages and `/api/*` endpoints. Deploy the whole folder as one Render Web Service.

1. Create a GitHub repository.
2. Upload the contents of this folder (so `server.py` and `render.yaml` are at repository root).
3. In Render, select **New → Blueprint** and connect the repository.
4. Render reads `render.yaml`. Confirm the service uses the **Free** plan.
5. Deploy and open the `onrender.com` URL shown by Render.

Health check: `/api/health`.

## Important free-tier behaviour

- The service sleeps after 15 minutes with no requests; the first visit after sleep may take around a minute.
- Free service local files are ephemeral. SQLite accounts, saved data and generated files may be lost on sleep/restart/redeploy.
- The app's static simulation data remains in the source repository and is restored on deployment.
- This is suitable for a college demonstration, not production or permanent user accounts.
- No public deployment is complete until you connect the repository and Render finishes a successful deploy.

Official documentation: https://render.com/docs/free
