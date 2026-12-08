# Spends

A personal UPI expense tracker for iPhone that you don't have to type into. Every time a bank sends a debit SMS, an iOS Shortcut forwards it to a Google Apps Script. The script parses the SMS and logs it to a Google Sheet. A small phone web app then lets you tap each spend into a category.

There's no server, no App Store and no Mac needed: a Google Sheet, about 300 lines of Apps Script and one Shortcuts automation.

## How it works

```
Bank SMS ──► iOS Shortcuts automation ──► Apps Script web app ──► Google Sheet
             ("Message contains           (parse amount, payee,        │
              'debited for'")              time, UPI ref; dedupe)       │
                                                                       ▼
                                          Phone web app ◄──── read/write via google.script.run
                                          (Today · sort · Stats)
```

- **Parsing:** YES Bank and ICICI UPI debit formats, plus a generic fallback. If an SMS can't be read, it's still saved along with the original message, so you can type in the amount yourself. "Requested money" (collect request) messages are ignored.
- **Learning:** once you sort a payee (`XXXXXX6996@ybl` → "chai", Food), that payee is pre-filled next time.
- **App:** a Today view with a running total and spends listed newest first. Tap a spend to sort it, create your own categories (emoji + name), mark transfers as "Not a spend", and add cash spends. The Stats tab shows monthly totals, day-by-day spending, a category breakdown and spending by time of day.

## Setup

1. Create a Google Sheet, then open **Extensions → Apps Script**. The script must be attached to the sheet.
2. Paste `Code.gs`. Add an HTML file named `Index` and paste `Index.html`.
3. Set `SECRET` in `Code.gs` to a long random string.
4. Run `setup()` once and authorize it. This creates the *Transactions*, *Rules* and *Categories* tabs.
5. Go to **Deploy → New deployment → Web app**. Set *Execute as*: **Me** and *Who has access*: **Anyone**. "Anyone with Google account" won't work, because the Shortcut can't sign in.
6. **App:** open `<exec URL>?k=<SECRET>` on your phone, then **Share → Add to Home Screen**. If Safari won't load it, use Chrome on iOS or turn off Safari's *Prevent Cross-Site Tracking*.
7. **Shortcut:** go to **Automation → Message → Message Contains `debited for` → Run Immediately**, then add these actions:
   - **URL Encode** → *Shortcut Input → Content*
   - **Get Contents of URL**: `<exec URL>?token=<SECRET>&sms=` + *URL Encoded Text*, Method **GET**

   Use GET rather than POST. Apps Script answers with a redirect, and when Shortcuts follows a POST through it, you get a "Drive: unable to open the file" error.

## Updating

After you edit the code: go to **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. Don't create a new deployment, or the URL will change.

Data edits made directly in the sheet (amounts, categories, emojis) show up in the app immediately.

## Adding a bank

Add a regex branch to `parseSms()` in `Code.gs` and check it with `testParse()`.
