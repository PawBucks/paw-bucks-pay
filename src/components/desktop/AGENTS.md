# Pet owner desktop layout

- Render the shared desktop frame through the parent route and an Outlet; enable it only for confirmed pet-owner accounts on explicitly allowed consumer paths at widths of at least 1024px — why: mobile, public entry pages and all business personas must retain their existing presentation.
- Scope desktop page styling to `.owner-workspace`; shared page headers return null only when the owner desktop context is active — why: shared merchant and phone headers must not change or duplicate notification subscriptions.