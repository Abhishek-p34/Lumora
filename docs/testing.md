# Manual verification checklist

Use a dedicated development database, two browser profiles and test accounts A and B. Record the observed outcome for each step before submission.

| Workflow | Expected result |
| --- | --- |
| Open Home signed out, then Explore | Home redirects to sign-in. Explore remains public. |
| Register both accounts, sign out and sign back in | Each account sees its own name. Duplicate registration gives a useful error. |
| A publishes a tagged post. B searches the same hashtag twice | The post appears both times without a stuck loading indicator. |
| B follows A, likes the post and comments. A edits the caption | Counts remain correct after editing and reloading. Both profiles show the expected relationship counts. |
| A deletes the test post | Check the development database for removal of the post and its related likes and comments. |
| A sends B a message. B replies and reacts | Both browsers update. Reloading preserves one copy of each message. |
| Switch conversations while loading history or sending, using a third test account | No previous draft, reply or delayed message appears under the new recipient. |
| Translate a received message with a supported provider pair | Compare meaning and language with the original. An unavailable provider should show an error. |
| Enable tracking in Wellbeing, stay on Home for a minute, hide the tab, then disable tracking | Saved Home time increases while visible. No new sessions are saved after opt-out. |
| Preview and edit a translated draft | Composer receives the edited result. The recipient sees nothing before Send. |
| Schedule, edit, cancel and retry messages | Verify pending, sent and failed states and one delivery per job. |
| Set a goal and quiet hours, start focus mode, save a mood twice | Feed pauses, reminders respect quiet hours and today's check-in updates in place. |
| Configure Supabase, upload and replace an image, then delete the post | Verify the new image renders and obsolete objects are removed from the test bucket. |
