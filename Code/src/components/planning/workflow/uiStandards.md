# Planning UI standards

## Layout
- StageHeader -> optional banner -> main body
- Body width should stay within a max width of 1400px and tables should span the available width
- One primary action sits in the top-right; secondary or destructive actions live in an overflow menu or reasoned modal

## Status colors
- Green: completed / allocated
- Blue: in progress / selected
- Amber: stale / needs attention / conflicts
- Red: blocked / errors / dropped
- Gray: not started / frozen
- Purple: forced or reopened

## Tables
- Sticky headers
- Search and filter drawer
- Row selection exposes bulk actions
- Server-side pagination with row counts formatted as “1–50 of 1,234”
- Export honors active filters

## Accessibility
- Visible focus rings
- Aria labels on icon buttons
- Keyboard-reachable stage rail

## Copy and data rules
- Sentence-case copy, verbs on buttons, no legacy ledger language
- Use thousands separators and no raw null values
- Lock core rows and explain disabled actions with tooltips

## Async states
- Loading skeleton
- Empty state with the next action
- Error state with retry flow
