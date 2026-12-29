# Option C: the ticket matrix

- The plan is one table. The columns are the 40 pipeline steps in order. The rows are the 142 tickets.
- The first rows are the agents and programs of the whole run. A step that runs has a blue, pulsing mark.
- The ticket page is one row of the same table. The columns keep their order. Each pass is one row.
- A follow-up ticket is under its source ticket. An arrow goes from the Follow-up stage back to Build.
- The counts in each stage header filter the rows. The board columns are filters too.
- Gain: a person learns one layout, and sees all tickets, all passes and all steps in one view.
- Gain: a problem that repeats in one step shows as a red column.
- Cost: 40 columns need a wide window. With the 400px chat pane open, the table must scroll sideways.
- Cost: the step names are vertical text. The table does not show the order in time.
- Cost: the steps without a log record (merge main tip, waits) show a dash until the pipeline records them.
