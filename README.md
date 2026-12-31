# ADHDone.

![ADHDone. butterfly](app/public/mark.svg)

A single-user planner for bringing shifts, reminders and UK pay estimates together at home. The interface starts in dark mode. Planner data lives in SQLite on your own machine.

## Start on Today

- **Today** shows your next commitment, up to three chosen tasks and your available spending money. Open **Calendar → Weekly review** for work hours, outstanding bills and reminders in the selected week.
- **Search** (magnifying glass or Ctrl/⌘ + K) finds tasks, routine steps, reminders and their notes, shifts, days off, bills, subscriptions, expenses, payslips and pots. Try a name, category or date in YYYY-MM-DD format.
- Under **Settings → Appearance**, select Dark, Light or Follow device. Appearance is saved on that device.
- To [install on an iPhone](https://support.apple.com/en-gb/guide/iphone/iphea86e5236/ios), open the private planner address in Safari at home. Choose **Share → Add to Home Screen**, turn on **Open as Web App** and tap **Add**. The butterfly opens the planner in its own window. Opening it still requires access to the NAS. No public address or new router port is required.

## Calendar

The calendar opens on **Week**. Tap a date to see its plans, mark it off or add an event, task, reminder, shift or bill. A blank rota is unconfirmed. Overnight shifts show on both dates. Use **Month** for a longer view, the date heading to jump ahead and **Filters** to hide a group of entries. With custom pay dates, select payday to open the corresponding budget.

- For an appointment, enter the start, finish, location and minutes of travel each way. An earlier finish time means the next day. Weekly, fortnightly, monthly and yearly repeats are supported. You can edit or skip one occurrence. A short month uses its last available date.
- **Find time** shows gaps from now on days with a shift, booked holiday or confirmed day off. It leaves out sick days and allows for travel, preparation, overnight recovery and timed Focus tasks. Untimed tasks, all-day labels, bills and reminders do not reserve time. Tap a gap to schedule a task or event.
- Under **Planning**, choose your daily search window and how much time to allow for showering, dressing, packing and rest after night work. Set a step to zero to skip it. The starting values are 09:00–18:00, 25 minutes of preparation and eight hours of rest after the return commute. Work journeys use **Settings → Shift defaults**.
- **Today** shows a countdown for departures in the next six hours. Tap it to see when to start getting ready. Time conflicts are warnings. An event series is checked up to a year ahead on save. All-day dates can use a 09:00 phone alert. Timed events can alert at departure.
- The optional follow-up in **Calendar → Planning** sends one additional generic push if an opted-in reminder is still open after the chosen delay. It starts switched off.

## Plans on an iPhone

In **Calendar → On my phone**, choose either option at home. Both are optional. Keep the NAS behind the home network and use trusted HTTPS.

- **Save offline copy** stores an encrypted 14-day snapshot in the current browser or Home Screen app. Use a separate passphrase with at least 12 characters. It contains titles and times for shifts, events, tasks and open non-bill reminders. Keep sensitive information out of titles. Save again after changes to update the copy. Reopen the same app offline and unlock the read-only view, or choose **Open copy**. A saved copy survives sign-out until removed or browser data is cleared.
- **Apple Calendar subscription** creates a private read-only link for shifts and events, covering the previous 31 days through the next 366. It excludes pay, bills, notes, locations, tasks and reminders. Copy it when it appears and [subscribe in Apple Calendar](https://support.apple.com/en-gb/guide/iphone/iph3d1110d4/ios). Refresh requires local network access. A cloud-only calendar service may be unable to reach your NAS. Anyone with the link and network access can read those titles and times. Keep the link out of shared accounts and logs. Replace or revoke it from the same menu.
- The one-off calendar download also includes your open reminders. It does not update automatically. Revoking a subscription stops new downloads. Remove copies you already imported separately.

## Focus

Capture a thought with **Today → Add new → Brain dump** or type straight into **Focus → Tasks**. Tasks need only a title. Choose up to three for today. Tomorrow, unfinished tasks return to the list. After a week the app suggests one older task at a time. You can put it aside for another week. Use the **Timer** and **Routines** tabs when you need them.

- **I’m overwhelmed** hides the navigation and shows one task with an optional timer. Pick another task or return to the list when ready.
- Tap a task to set its energy level or **Plan a time**. Pick the next marked day off, find an available slot this week or move unfinished work to tomorrow. The energy picker suggests one task at a time.
- The Pomodoro timer offers 25 minutes of focus, then a five-minute break, with a 15-minute break every fourth round. Start each interval when ready. The deadline survives reloads. Timer completion is shown in the app.
- Edit the morning, before-work and bedtime checklists or create your own. Ticks reset at midnight in the planner’s time zone. Under **Show on**, choose daily, early, late, night, after a night shift or a day marked off.

## Budget between paydays

In **Budget**, use **Add expense** to record a purchase. Only the amount is required. Give it a name and choose a category if you like. The next time you type the same name, the app can suggest that category. You can also add an expense from **Today**.

**Budget → Pay → Enter actual pay** saves take-home pay and optional gross pay for a scheduled payday. Check the difference against the rota estimate and review **Earnings & payslips** by calendar year and month of payment. Totals use the actual amounts you enter and estimates elsewhere, including logged future shifts. If your pay schedule changes, review any unmatched payslips.

**Available to spend** starts with your take-home pay or the rota estimate. It subtracts bills, purchases and net contributions to savings pots. The daily amount divides any positive remainder over the days left, including today and excluding the next payday, rounded down to pennies. No bank balance is read and no money is moved.

By default each payday starts a fresh budget. Under **Budget settings**, turn on **Roll over leftover money** to bring a positive balance into the next budget. To specify a starting amount for a single budget, choose **Use an opening balance**. This replaces both pay and incoming rollover for that budget. It leaves your payslips intact.

For a last-day payday, 31 December funds **all** January bills, including those on 31 January. Purchases and savings from 31 December through 30 January count against that same pay. The next spending window starts on 31 January. Other schedules count bills in the spending window. If no payday is specified, the budget assumes the last day of each work period.

- Open **Category budgets** to set optional limits for purchases and see where your money went. Bills and savings are counted separately.
- Tap **Savings** to set a goal and optional starting balance for each pot. Record deposits and withdrawals as you go. Existing savings do not reduce current pay.
- In **Bills → Subscriptions**, select a recurring bill or add a new one. Review monthly costs and the 12-month forecast and set in-app renewal warnings. Removing tracking keeps the underlying bill. Stop its schedule separately when you cancel it.
- **Pay → Extra shift calculator** shows how much another shift could add after breaks and estimated deductions. It leaves your rota unchanged.

- **Trends** compares spending across six budgets. Set an optional **Warn me below** amount in **Budget settings** for a low balance warning on Budget and Today.
- Under **Bills → Annual bills**, see how much to put aside each month for each yearly payment. Link a savings pot to track progress. Deposits are manual.
- **Compare payslip** uses the actual gross amount when supplied to separate gross pay differences from estimated deductions. A matching shift amount is a clue to check against your records.

## Life admin and shopping

Open **Reminders → Life admin** for MOT, insurance, passport, driving licence, prescription and other renewals. Choose when the linked reminder should fire and set the next date after renewal. The due date appears on Calendar too.

**Today → Add new → Shopping lists** opens reusable lists. Add estimated prices, tick purchases and optionally enter the final receipt total in Budget. Reuse the list for a new shop. Each checkout can only post once.

## Reminders

Choose a daily, weekly, fortnightly, four-weekly or monthly repeat. **Until I stop it** adds upcoming occurrences automatically on the NAS, six weeks ahead. The open list groups later repeats. You can change a single occurrence or this and future reminders. To stop, use **Delete** and tick the option for later entries. A fixed number of repeats is still available.

Snooze for ten minutes or an hour, until 7 pm, until 9 am tomorrow, or until 9 am on the next date marked Off in the rota. Snoozing a shift alarm separates it from the shift. In **Settings → Notifications**, use **Send test notification** after setting up ntfy. Check your phone too, as the server can only confirm acceptance by ntfy.

## Recurring bills

Open **Budget → Add expense** and tick **This is a bill**. Choose a first due date and whether it repeats. You can also open a purchase and turn it into a bill. The purchase counts as the first paid instalment, once. Use **Undo** straight away to reverse the change.

A bill can be a one-off or repeat weekly, every two weeks, every four weeks, monthly, quarterly or yearly. A bill due on the 31st uses the last day of a shorter month, then returns to the 31st. Under **More options**, you can choose the last day of every month or set an end date.

- **Budget** shows upcoming bills. **Calendar** shows bills on their due dates. In **Budget → Bills**, move between budgets or open **All bill schedules** to find less frequent payments.
- Tick a payment to mark it paid. Tap its name to skip it, adjust one amount or change or stop the schedule from that date. You can undo a payment or skip under **Paid or skipped**. Earlier payments are retained.
- For bills like electricity, choose **Amount varies** and enter an estimate. Open each payment and use **Confirm amount** to replace its estimate with the actual amount, even after a Direct Debit was marked paid.
- For **Direct Debit**, tick the box when adding a bill or select the next payment and choose **Edit schedule**. Future payments show as scheduled. On the due date in the planner’s time zone, each payment moves to **Paid or skipped** as **Auto-paid**, even if the planner was offline. No phone alerts are sent for Direct Debits. If one fails, select **Mark unpaid**. This changes only that payment. You can skip, correct or restore it without affecting future payments.
- With **Payday → Last day**, each payday covers the following calendar month’s bills. Purchases count towards the spending window for the date you entered.
- Marking a bill paid moves it from still due to spent. Skipped payments are excluded. Record a payment once, either as a bill or as an expense. Existing expenses stay as entered.
- If ntfy is configured, optionally enable a generic 09:00 reminder on each unpaid due date. The server checks during the 09:00 hour in the planner’s time zone. It needs to be running and connected. No bill names or amounts are sent.

Existing bills stay manual until you select Direct Debit. Automatic status is a budgeting assumption. ADHDone. does not initiate payments or check your bank account.

## Shift presets

Under **Rota → Week options**, **Shift pattern** repeats a sequence of up to 56 days across as many as 366 days. Preview the result before applying. Existing shifts and marked days off are preserved. **Overtime** compares paid work with contracted hours over the selected week and the previous three weeks. It separately shows enhanced hours and the extra pay from shift multipliers.

In **Rota → Week options**, **Copy previous week** fills empty days in a draft and leaves existing entries alone. **Clear week** prepares a draft too. Review the changes before saving. Edit split shifts separately in the shift log.

Change a preset to include an automatic reminder. Set your commute in Settings and choose **Leave for work** to calculate when to set off. Enable phone alerts separately. Missed alarms are not copied into the past.

In **Settings**, use **Shift defaults** for contracted hours and **Holiday & sick pay** for leave allowance and leave year. The rota compares planned and completed paid work against your contract. It subtracts both taken and booked holidays from your entered allowance. It does not calculate statutory entitlement.

For enhanced pay, set a multiplier on a shift or preset. It applies to the whole shift or to paid minutes past a chosen threshold on that shift. For example, 1.5× after five paid hours leaves the first five paid hours at your base rate.

Use **Rota → Manage presets → Add preset** for a new work shift. Enter a name and times, choose a colour, and leave the hourly rate blank to use your usual rate. Overnight shifts and automatic breaks work the same way as other shifts.

Select a preset in **Manage presets** to rename it or **Remove** to take it off the rota. Built-in buttons, including Holiday, SSP, Off and Clear, are available again under **Manage presets**. Removing a custom preset deletes that shortcut. Your saved shifts, reminders and unsaved week stay intact. The preset list is saved on the planner server.

## Pay dates

Go to **Budget → Pay → Set pay dates** or **Settings → Pay & tax → Pay cycle → Custom monthly dates**. Pick a cutoff and payday. The start date tracks the day after the last cutoff. Changing the start date also moves the cutoff to keep each shift in exactly one period.

For example, work from 26 November through 25 December belongs to the December payslip with a payday on the 28th. Change payday to the 5th and it belongs to the January payslip instead. **Budget → Pay** shows estimates for this month and next month based on when you get paid. Choosing **Last day** assigns the following month’s bills to each payday without changing your cutoff.

Short months use the last available day. Payday follows the next month if its selected day is earlier than the selected cutoff, even when February shortens both. There is no automatic bank holiday or weekend adjustment. An overnight shift belongs to its start date.

Existing weekly, fortnightly, four-weekly, monthly and fixed-length settings keep their previous behaviour. Pay is an estimate using [2026/27 UK figures](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027), calculated per period. Check your payslip for deductions and leave entitlements.

## Automatic holiday pay

Choose **Holiday** in the rota or shift editor. New holidays use your shift average by default. **Settings → Holiday & sick pay** shows today's estimate, the number of weeks used and an optional fallback rate. You can change the default there or in the Holiday preset.

- ADHDone. uses the last 52 complete Sunday–Saturday weeks with paid work, looking back up to 104 weeks. If you have fewer, each logged week counts once. If you only have shifts in the current week, you get a provisional daily estimate.
- Each day of leave uses earlier completed work only. For future holidays the estimate updates as you work. Corrections to past shifts update affected estimates, including pay totals and exports.
- The daily estimate divides gross work earnings by distinct work dates. Each shift uses its recorded rate and paid minutes after breaks. Split shifts on one date count as one day. Overnight work belongs to its start date. SSP, holiday entries, unpaid time and future shifts stay out of the average.
- Without eligible shifts or a fallback, a holiday stays pending and adds nothing to pay totals. You can still save it and add earlier shifts later.

Existing manual amounts stay fixed. To recalculate one, open **Rota → Shift log by pay period**, select the holiday, tick **Use my shift average** and save. Untick it to enter a confirmed amount.

[UK guidance](https://www.gov.uk/holiday-entitlement-rights/holiday-pay) covers a week's pay. The daily figure here estimates one typical worked day. Your employer may convert weeks to days differently or include other payments, such as regular overtime or commission, that aren't in your shift log.

## Backups and restore

At startup and each new planner day, the server saves a consistent SQLite snapshot under `backups/` in the planner volume. The latest 14 daily, five manual and five pre-restore snapshots are retained separately. **Settings → Data & backups → Back up or restore** lists available copies, lets you download them, and can restore a listed snapshot after confirmation. Restoration replaces planner data across devices and first saves the current state so you can undo it. Refresh any other open tabs. Passwords and ntfy configuration stay in the separate environment file.

The snapshots include personal information. Keep a private copy off the NAS to protect against loss of the drive. To recover a downloaded snapshot on a new installation, stop the app, keep the original volume, and put the trusted SQLite file into a fresh application volume as `adhdone.sqlite`, readable and writable by the container's node user. Start the same or a newer release with your existing configuration. Never commit a snapshot or environment file to Git.

## Upgrading an existing home installation

Back up your planner volume and save the current Compose settings before updating. Keep the existing project. The example for new installations below would create a different volume.

1. In your existing Docker project, use `ghcr.io/kylelekyle/adhdone:latest` for the app image. If you already use it, leave the image line alone.
2. If you still have a `./app:/app:ro` source mount, remove only that line. It would hide the code in the image.
3. Keep the current volume mapped to `/home/node` **with its existing name**. Keep the project and service names, local `planner.env`, HTTPS proxy, certificates and network settings intact.
4. Pull the latest image and redeploy the project. Refresh the page, sign in again and check your saved entries. The previous password setting is still accepted.

On first start, ADHDone. checks the previous SQLite database and renames it to `adhdone.sqlite` in the same volume. To roll back to an older image that uses the former filename, restore the pre-upgrade volume backup with that image. To pin an image version, use the tag `sha-<full commit SHA>`.

## New installations

Create a private `planner.env` outside version control. Set `ADHDONE_PASSWORD` to a unique random password of 12–256 characters. Use an empty `NTFY_TOPIC` to disable phone reminders. The following Compose example listens only on loopback for use behind a local HTTPS reverse proxy. The application uses secure session cookies. Provide trusted HTTPS before signing in. Keep this service off public networks.

```yaml
services:
  adhdone:
    image: ghcr.io/kylelekyle/adhdone:latest
    init: true
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    env_file: ./planner.env
    volumes:
      - adhdone-data:/home/node
    ports:
      - "127.0.0.1:8787:8080"
volumes:
  adhdone-data:
```

For phone reminders use a **different** random topic of 32–64 ASCII letters, digits, hyphens or underscores, including at least eight distinct characters. Subscribe to the exact topic on ntfy.sh, then recreate the app container after saving the environment file. Anyone who knows the topic can read and send notifications. Only the generic message “A reminder is due.” is sent for opted-in alerts. The provider can see the topic, source IP and timing. No inbound connection to the planner is needed.

## Development

Use Node.js 24 and run `node --test test/*.test.mjs` from the repository root. The application has no npm dependencies. Tests use temporary data and simulated notification delivery.

The GitHub Actions workflow runs the tests, starts a read-only container with a temporary data volume, then publishes Linux amd64 and arm64 images to GitHub Container Registry for commits to main. The images contain only the application and runtime. Keep credentials, deployment-specific settings and database backups out of this repository.
