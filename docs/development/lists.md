# Lists

Every list screen (Projects, Experiments, Samples, Materials, Protocols and the
rest) is built from the same pieces in `src/components/inventory/`. Each piece
says one thing once.

## Counts

- **Tabs count.** The active tab shows how many rows it holds ("Open 12"). The
  header (`ListHeader`) states no count of its own.
- **The footer is silent** unless a search or filter hides rows from the tab in
  view. Then `ListFooter` says "12 hidden by filter · Show all", and Show all
  clears the page's `q` and `filter`. Pass the rows the tab holds and the rows on
  screen: `<ListFooter hidden={hiddenCount(inTab, shown)} />`.
- A paged list that counts on the server counts the tab twice, with and without
  the search and filter, and passes the difference (see Samples and
  Experiments).
- The footer never says "1 selected" for the row the inspector shows. A count of
  ticked rows belongs to the bulk bar.

## Status filtering

One rule:

- **Tabs** for the three to five views people switch between (Open, Mine, All,
  Archived).
- **Filter** for everything else, status included. `useRowFilter` and
  `useColumnFilter` build it from the table's columns, so a list with a status
  column already filters by status.
- No status dropdown beside Filter, no second row of dropdowns, and never tabs
  and a dropdown for the same thing.
- Cut a tab that equals All in normal use. Mine stays: it differs for most
  people.
- A tab is a view of this list. A different page (Spend, Usage, Agents) is not a
  tab of it.

## Inspector

- Opens only when a row is picked, from a click or `?selected=`. It never opens
  itself on the first row.
- The title links to the record. There is no separate Open button.
- `DescriptionList hideEmpty` leaves out rows with no value.
- One primary button per screen.
