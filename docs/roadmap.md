# Lumora feature roadmap

These three features have local implementations. Release verification still requires two accounts, a development MongoDB database and a configured LibreTranslate instance.

## 1. Message translation

- For received messages, right-click or long-press and choose Translate. Review the original and translation side by side, then copy the result.
- For outgoing messages, type a draft and choose Translate draft. Select English, Hindi or Marathi, preview the result, edit it and choose Use in composer. Send and Schedule remain separate actions.
- Translation sends the requested text to the configured provider. Confirm all required language pairs on the running provider, including Marathi, before demonstrating them.

## 2. Scheduled messages

Open Schedule in the conversation. Choose a future local time and confirm the text. Pending jobs can be edited or canceled. A scheduled message is standalone, even if the composer contains a reply.

MongoDB stores the delivery time as an instant. The Node server checks for due jobs every five seconds, including overdue jobs after a restart. The browser can be closed. The server and database must be running to deliver.

The worker claims each job atomically. A sending job can be reclaimed after a 60-second lease. Retries reuse the job ID as part of the message key, backed by the unique sender and client message ID index. Failed jobs can be retried or canceled. Sent jobs retain delivery metadata and the text is available in chat.

Release check: schedule a message, restart the API before delivery and confirm that exactly one message appears. Test editing, cancellation and failed delivery independently.

## 3. Digital wellbeing

Open Wellbeing from the clock icon. Tracking is optional. Existing Home consent stays limited to Home until the user explicitly enables Explore, Messages and Profile. The report shows today and the previous six local calendar days, with totals by section. Sessions are recorded approximately every 30 seconds and on visibility or section changes.

Set a daily goal, break interval, quiet hours and individual reminder preferences. Reminders appear inside the app. Focus mode temporarily pauses Home, Explore and reminders in the current tab. Reloading ends focus mode. Suggestions use the daily goal and recorded time.

Daily check-ins offer five mood choices and an optional journal. Saving again updates the same local date. The dashboard shows the latest 30 entries. Journal text is stored in MongoDB under the account. It is not end-to-end encrypted.

Release check: verify opt-out, midnight boundaries, quiet hours crossing midnight, and account-specific check-in history on a live development database.
