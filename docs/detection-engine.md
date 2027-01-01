# Detection engine

`src/core/detect.js` checks one company's records against that company's own rules. It is plain calculation with no AI. The same setup, records and time always give the same result.

The engine names no company, product or machine. Everything specific is in the files in `companies`. Tests fail if a name from one of them appears in the code. See [company-file.md](company-file.md).

## Results

| State | Meaning |
|---|---|
| `passes` | Recent records show that the rule is met |
| `fails` | The rule is broken. This is a finding |
| `watching` | A warning sign, but too little to raise a finding |
| `not_enough_data` | Records are missing, old or contradictory. Never treated as healthy |

Every result carries the settings used and the records behind it. A finding is also **confirmed** or **suspected**, and says why.

## Rules

| Type | Fails when | Label | Not enough data when |
|---|---|---|---|
| `stock_shortage` | Stock lasts no longer than the slowest delivery, or less than the minimum cover | Confirmed. The run-out date is a projection | No count, too few days of use, old records, more used than counted, or counts at one time that disagree |
| `overspending` | Spending is above the set percentage of the approved limit | Confirmed | No expenses recorded (credits alone do not count), the period is not current, or the last record is too old to prove a budget healthy |
| `rising_reading` | The last readings are all at or above the limit, or climb by the set amount | Suspected. The readings do not show the cause | Too few readings, an old last reading, a gap between readings, or readings at one time that disagree |

If records disagree but every version of them breaks the rule, it is still a finding.

Old records can still prove overspending, because it has already happened.

An unreadable record or a wrong setup stops the whole check with a reason. Leaving a bad record out quietly could hide a problem.

## The sample companies

| | Supermarket | Factory | Guesthouse |
|---|---|---|---|
| Stock | Rice lasts 2 days, delivery takes 4: **fails** | Packaging film lasts 3.6 days, delivery takes 5: **fails** | Linen lasts 2.4 days, delivery takes 3: **fails** |
| Budget | Facilities is ₦63,000 over: **fails**. Promotions: passes | Maintenance has spent ₦610,000 of ₦900,000: **passes** | Generator fuel is ₦40,000 over: **fails**. Kitchen: passes |
| Temperature | Cold room 4.1 to 6.3 °C, limit 5: **fails** | Motor bearing 88 to 94 °C, limit 90: **fails** | Fridge 3.2 to 3.5 °C, limit 5: **passes** |

All records are synthetic. Two limits come from published guidance:

- Cold room, 5 °C: the World Health Organization advises keeping perishable food [preferably below 5 °C](https://www.afro.who.int/sites/default/files/2017-06/fan_5keys_en%20%282%29.pdf).
- Motor bearing, 90 °C: TECO-Westinghouse gives [90 to 110 °C as the alarm range](https://www.tecowestinghouse.com/Stock_Motor_PDF/RTD_Alarm_Trip_Settings.pdf) for anti-friction bearings. Another motor may need another limit.

## Limits

- Three rule types. Another kind of problem needs a new type in `src/core/rules`.
- The run-out date assumes use continues at the recent average. It does not know about weekends or holidays.
- A day with no recorded use is unknown, so it is left out of the average.
- The engine checks what is recorded. It cannot tell that a record is false.
- The order options and inspection choices in the setup files are used to compare responses. See [problem-to-fix.md](problem-to-fix.md).
