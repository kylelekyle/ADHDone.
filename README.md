# ADHDone.
An ADHD'ers dream self host app

![ADHDone. butterfly](app/public/mark.svg)

A single-user planner for bringing shifts, reminders and UK pay estimates together at home. The interface starts in dark mode. Planner data lives in SQLite on your own machine.

## Start on Today

- **Today** shows your next commitment, up to three chosen tasks and the current spending budget. **Weekly review** looks ahead seven days, including paid work hours, outstanding bills and open reminders. The arrows move one week at a time.
- **Search** (magnifying glass or Ctrl/⌘ + K) finds tasks, routine steps, reminders and their notes, shifts, days off, bills, subscriptions, expenses, payslips and pots. Try a name, category or date in YYYY-MM-DD format.
- Under **Settings → Appearance**, select Dark, Light or Follow device. Appearance is saved on that device.
- To [install on an iPhone](https://support.apple.com/en-gb/guide/iphone/iphea86e5236/ios), open the private planner address in Safari at home. Choose **Share → Add to Home Screen**, turn on **Open as Web App** and tap **Add**. The butterfly opens the planner in its own window. Opening it still requires access to the NAS. No public address or new router port is required.

## Focus

Capture a thought with **Today → Add new → Brain dump** or type straight into **Focus**. Tasks need only a title. Choose up to three for today. Tomorrow, unfinished tasks return to the list. After a week the app suggests one older task at a time. You can put it aside for another week.

- **I’m overwhelmed** shows one manageable task. Pick another or go back to the full list when ready.
- The Pomodoro timer offers 25 minutes of focus, then a five-minute break, with a 15-minute break every fourth round. Start each interval when ready. The deadline survives reloads. Timer completion is shown in the app.
- Edit the morning, before-work and bedtime checklists or create your own. Ticks reset at midnight in the planner’s time zone.

## Money between paydays

**Money → Enter actual pay** saves take-home pay and optional gross pay for a scheduled payday. Check the difference against the rota estimate and review **Earnings & payslips** by calendar year and month of payment. Totals use the actual amounts you enter and estimates elsewhere, including logged future shifts. If your pay schedule changes, review any unmatched payslips.

**Safe to spend** starts with the most recent payday. It subtracts bills, purchases and net contributions to savings pots. The daily amount divides any positive remainder over the days left, including today and excluding the next payday, rounded down to pennies. It uses your entries only. No bank balance is read and no money is moved. It starts afresh on payday.

For a last-day payday, 31 December funds **all** January bills, including those on 31 January. Purchases and savings from 31 December through 30 January count against that same pay. The next spending window starts on 31 January. Other schedules count bills in the spending window. If no payday is specified, Safe to spend assumes the last day of each work period.

- Choose a category when recording an expense. **Spending by category** shows the purchases behind the total. Existing expenses start in Other.
- Give a savings pot a goal and optional opening balance. Record deposits and withdrawals as you go. The opening amount is existing savings and does not reduce current pay.
- In **Subscriptions**, select a recurring bill or add a new one. Review monthly costs and the 12-month forecast and set in-app renewal warnings. Removing tracking keeps the underlying bill. Stop its schedule separately when you cancel it.
- **Extra shift calculator** shows how much another shift could add after breaks and estimated deductions. It leaves your rota unchanged.

## Reminders

Choose a daily, weekly, fortnightly, four-weekly or monthly repeat. **Until I stop it** adds upcoming occurrences automatically on the NAS, six weeks ahead. The open list groups later repeats. You can change a single occurrence or this and future reminders. To stop, use **Delete** and tick the option for later entries. A fixed number of repeats is still available.

Snooze for ten minutes or an hour, until 7 pm, until 9 am tomorrow, or until 9 am on the next date marked Off in the rota. Snoozing a shift alarm separates it from the shift. In **Settings → Phone reminders**, use **Send test notification** after setting up ntfy. Check your phone too, as the server can only confirm acceptance by ntfy.

## Recurring bills

Open **Money → Bills → Add bill**. Enter the amount, first due date and frequency. Leave the end date blank for an ongoing bill. Choose weekly, every two weeks, every four weeks, monthly, quarterly or yearly. A bill due on the 31st uses the last day of a shorter month, then returns to the 31st. For a bill that always falls on the last day, tick the month-end option.

- **Today** shows the earliest unpaid bill. **Calendar** shows bills on their due dates. In **Money**, move between months or use **All bill schedules** to find less frequent bills.
- Tick a payment to mark it paid. Tap its name to skip it, adjust one amount or change or stop the schedule from that date. You can undo a payment or a skip under **Paid or skipped**. Earlier payments are retained. To correct a paid amount, mark it unpaid first.
- For **Direct Debit**, tick the box when adding a bill or select the next payment and choose **Edit schedule**. Future payments show as scheduled. On the due date in the planner’s time zone, each payment moves to **Paid or skipped** as **Auto-paid**, even if the planner was offline. No phone alerts are sent for Direct Debits. If one fails, select **Mark unpaid**. This changes only that payment. You can skip, correct or restore it without affecting future payments.
- With **Payday → Last day**, each payday covers the following calendar month’s recurring bills. Select the linked month on a pay card to see its bills. Purchases keep the dates you entered and count towards the corresponding spending window.
- Marking a bill paid moves it from still due to spent. Skipped payments are excluded. Record a payment once, either as a bill or as an expense. Existing expenses stay as entered.
- If ntfy is configured, optionally enable a generic 09:00 reminder on each unpaid due date. The server checks during the 09:00 hour in the planner’s time zone. It needs to be running and connected. No bill names or amounts are sent.

Existing bills stay manual until you select Direct Debit. Automatic status is a budgeting assumption. ADHDone. does not initiate payments or check your bank account.

## Shift presets

**Copy previous week** fills empty days in a draft and leaves existing entries alone. Check any skipped split or overlapping shifts, then save the week. Change a preset to include an automatic reminder. Set your commute in Settings and choose **Leave for work** to calculate when to set off. Enable phone alerts separately. Missed alarms are not copied into the past.

Set optional weekly contracted hours (including zero), a leave allowance in days and the start of your leave year in Settings. The rota compares planned and completed paid work against your contract. It subtracts both taken and booked holidays from your entered allowance. It does not calculate statutory entitlement.

For enhanced pay, set a multiplier on a shift or preset. It applies to the whole shift or to paid minutes past a chosen threshold on that shift. For example, 1.5× after five paid hours leaves the first five paid hours at your base rate.

On **Rota**, use **+ Add preset** for a new work shift. Enter a name and times, choose a colour, and leave the hourly rate blank to use your usual rate. Overnight shifts and automatic breaks work the same way as other shifts.

Select any button and choose **Edit preset** to rename it or **Remove** to take it off the rota. Built-in buttons, including Holiday, SSP, Off and Clear, are available again under **+ Add preset → Add back**. Removing a custom preset deletes that shortcut. Your saved shifts, reminders and unsaved week stay intact. The preset list is saved on the planner server.

## Pay dates

Go to **Money → Set pay dates** or **Settings → Pay cycle → Custom monthly dates**. Pick a cutoff and payday. The start date tracks the day after the last cutoff. Changing the start date also moves the cutoff to keep each shift in exactly one period.

For example, work from 26 November through 25 December belongs to the December payslip with a payday on the 28th. Change payday to the 5th and it belongs to the January payslip instead. Today and Money show estimates for the month you get paid. The shift log and detailed spending view open on the active work period. Choosing **Last day** assigns the following month’s bills to each payday without changing your cutoff.

Short months use the last available day. Payday follows the next month if its selected day is earlier than the selected cutoff, even when February shortens both. There is no automatic bank holiday or weekend adjustment. An overnight shift belongs to its start date.

Existing weekly, fortnightly, four-weekly, monthly and fixed-length settings keep their previous behaviour. Pay is an estimate using [2026/27 UK figures](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027), calculated per period. Check your payslip for deductions and leave entitlements.

## Automatic holiday pay

Choose **Holiday** in the rota or shift editor. New holidays use your shift average by default. **Settings → Paid leave** shows today's estimate, the number of weeks used and an optional fallback rate. You can change the default there or in the Holiday preset.

- ADHDone. uses the last 52 complete Sunday–Saturday weeks with paid work, looking back up to 104 weeks. If you have fewer, each logged week counts once. If you only have shifts in the current week, you get a provisional daily estimate.
- Each day of leave uses earlier completed work only. For future holidays the estimate updates as you work. Corrections to past shifts update affected estimates, including pay totals and exports.
- The daily estimate divides gross work earnings by distinct work dates. Each shift uses its recorded rate and paid minutes after breaks. Split shifts on one date count as one day. Overnight work belongs to its start date. SSP, holiday entries, unpaid time and future shifts stay out of the average.
- Without eligible shifts or a fallback, a holiday stays pending and adds nothing to pay totals. You can still save it and add earlier shifts later.

Existing manual amounts stay fixed. To recalculate one, open **Rota → Shift log by pay period**, select the holiday, tick **Use my shift average** and save. Untick it to enter a confirmed amount.

[UK guidance](https://www.gov.uk/holiday-entitlement-rights/holiday-pay) covers a week's pay. The daily figure here estimates one typical worked day. Your employer may convert weeks to days differently or include other payments, such as regular overtime or commission, that aren't in your shift log.

## Backups and restore

At startup and each new planner day, the server saves a consistent SQLite snapshot under `backups/` in the planner volume. The latest 14 daily, five manual and five pre-restore snapshots are retained separately. **Settings → Your data → Back up or restore** lists available copies, lets you download them, and can restore a listed snapshot after confirmation. Restoration replaces planner data across devices and first saves the current state so you can undo it. Refresh any other open tabs. Passwords and ntfy configuration stay in the separate environment file.

The snapshots include personal information. Keep a private copy off the NAS to protect against loss of the drive. To recover a downloaded snapshot on a new installation, stop the app, keep the original volume, and put the trusted SQLite file into a fresh application volume as `daymark.sqlite`, readable and writable by the container's node user. Start the same or a newer release with your existing configuration. Never commit a snapshot or environment file to Git.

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
