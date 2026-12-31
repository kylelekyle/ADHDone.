# ADHDone.
An ADHD'ers dream self host app

![ADHDone. butterfly](app/public/mark.svg)

A single-user planner for bringing shifts, reminders and UK pay estimates together at home. The interface starts in dark mode. Planner data lives in SQLite on your own machine.

## Pay dates

Go to **Money → Set pay dates** or **Settings → Pay cycle → Custom monthly dates**. Pick a cutoff and payday. The start date tracks the day after the last cutoff. Changing the start date also moves the cutoff to keep each shift in exactly one period.

For example, work from 26 November through 25 December belongs to the December payslip with a payday on the 28th. Change payday to the 5th and it belongs to the January payslip instead. Today and Money show estimates for the month you get paid. The shift log and spending view use the active work period.

Short months use the last available day. Payday follows the next month if its selected day is earlier than the selected cutoff, even when February shortens both. There is no automatic bank holiday or weekend adjustment. An overnight shift belongs to its start date.

Existing weekly, fortnightly, four-weekly, monthly and fixed-length settings keep their previous behaviour. Pay is an estimate using [2026/27 UK figures](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027), calculated per period. Check your payslip for deductions and leave entitlements.

## Upgrading an existing home installation

Back up the planner volume and keep the original Compose settings for rollback. Wait for a successful image build. In **the existing project**, change just the app service.

1. Set the daymark image to `ghcr.io/kylelekyle/adhdone:latest`.
2. Remove the old `./app:/app:ro` mount. Otherwise the old files hide the code in the image.
3. Keep the project and service names, the `daymark-data:/home/node` volume, the local `planner.env`, HTTPS proxy, certificates and network configuration unchanged.
4. Pull the image and redeploy. Check your saved entries after signing in. For later releases, update the project image and recreate the container. No files need copying. To pin a version use `sha-<full commit SHA>`.

## New installations

Create a private `planner.env` outside version control. Set `DAYMARK_PASSWORD` to a unique random password of 12–256 characters. Use an empty `NTFY_TOPIC` to disable phone reminders. The following Compose example listens only on loopback for use behind a local HTTPS reverse proxy. The application uses secure session cookies. Provide trusted HTTPS before signing in. Keep this service off public networks.

```yaml
services:
  daymark:
    image: ghcr.io/kylelekyle/adhdone:latest
    init: true
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    env_file: ./planner.env
    volumes:
      - daymark-data:/home/node
    ports:
      - "127.0.0.1:8787:8080"
volumes:
  daymark-data:
```

For phone reminders use a **different** random topic of 32–64 ASCII letters, digits, hyphens or underscores, including at least eight distinct characters. Subscribe to the exact topic on ntfy.sh, then recreate the app container after saving the environment file. Anyone who knows the topic can read and send notifications. Only the generic message “A reminder is due.” is sent for opted-in alerts. The provider can see the topic, source IP and timing. No inbound connection to the planner is needed.

## Development

Use Node.js 24 and run `node --test test/*.test.mjs` from the repository root. The application has no npm dependencies. Tests use temporary data and simulated notification delivery.

The GitHub Actions workflow runs the tests, starts a read-only container with a temporary data volume, then publishes Linux amd64 and arm64 images to GitHub Container Registry for commits to main. The images contain only the application and runtime. Keep credentials, deployment-specific settings and database backups out of this repository.
