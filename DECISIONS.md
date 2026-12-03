# Decisions

Yours to write, not your AI's. Short is good — bullets are fine, and half a page is
plenty. We read this first.

## What did the spec not tell you?

There are things this brief doesn't specify. Which ones did you hit, what did you decide,
and why?

- I usually like to have a bit more of product definition for the projects I worked, some more context on it's goal, so I'm in a position of making better decisions and also be able to ask questions on what might be obvious for others but ambiguous to me.
- The definition of work days. Since there is no indication of these I assumed that every day in the period of an assignment entry counts, especially because the seed data wasn't in a revealing pattern for days-off. It is possible to just set each assignments period in such a way that days-off exists, by having them always start at the first day after the day/days off and then end the day before the next day/days off, so this is what I will assume.
- No definition of holidays or leave. It is still possible to have these by setting the assignments using a similar logic as I explained for the days off, so I also assumed that.
- The two time fields are a bit confusing, so this is what I assumed:
  - weekly_hours is the person's time budget for a week.
  - hours_per_day is the hours they spend on that project on each day of the assignment.
- I was not entirely sure on how to display the over allocation so this is want I assumed:
  - Over and under: allocated > capacity is red. Allocated < capacity is green, meaning there's room for another project. Equal is neutral.
- Should people be able to work in several projects at once? I assumed that yes, and hours are summed across projects (Dee is on Atlas and Corvus in w/c 2026-01-05).
- There was no indication on how big this tool might grow, so I just looked at the current data and made decisions accordingly: production has thousands of people and two years of data so it will probably grow quite considerably.
- No indication on how the grid should refresh.
- No indication on what should happen when an edit fails, for some reason.
- No indication of what should happen if two people edit values at the same time.
- No definition of when a week starts or ends, so I assumed Monday to Sunday.



## What did you notice that looked wrong?

Anything in the output that didn't match what you expected. Whether you fixed it or left
it, we want to know you saw it.

- The assignment periods didn't seem to have a very logical pattern, which makes it hard to figure what is the definition of a work week.
- Duplicate rows:
  - 87% of assignment rows are identical except for id, with up to 14 copies each.
  - They look like one day's booking split into 14 pieces plus a remainder row (Ana: 14 × 0.5 + 1.0 = 8h/day). We sum them all.
  - Nothing confirms this, and the schema has no constraint that would catch real duplicates.
  - The copies were appended in a block after id 8,413.
  - This might just be because it's a seed and is made of data in a certain pattern
- What happens when someone is edited to a 0h capacity (Eli)? Any allocation counts as over, and depending on how far ahead the assignments are filled in it can happen easily, unless the person is no longer working, but also in that case what happens to periods in the past?
- When weekly hours are edited since we have no history or any time assignment I think it can very easily lead to grid being wrong, especially for past weeks. I accepted it since we can't really change the schema and I don't feel it is correct to add runtime scripts to work around this, so I worked with what I had.
- No CHECK constraints: the API has to validate input itself.

## What did the AI get wrong that you caught?

One concrete example. Every real session has one.

- The agent insisted on defining a workweek as a Monday to Friday one, which I don't believe it is correct and there is also no seed data to support this.
- The agent thought the hours_per_day field was a fraction-of-a-day value, which I had to correct.
- The agent thought some of the data that resulted in over allocation was incorrect, but I had to indicate that detecting those in the grid is the purpose of the application, so it should be correct.
- The agent wanted to implement a runtime script to change the schema and improve the application, which I don't think is correct and stopped it from doing it.

## What would you do differently with a week?

- Validate what's missing from the spec.
- Probably improve some of the ambiguous, after the validation.
- Implement better testing.
- Implement some rules for agents working on the project, with more context on it's purpose.
- Expand the app to also have budget per project, and be able to show going over or under budget.
- Do a bit more of manual review of the code.
- Improve the user experience and overall looks.