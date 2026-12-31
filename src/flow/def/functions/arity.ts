/** Function name to [min, max] argument count. */
export const ARITY: Record<string, [number, number]> = {
  len: [1, 1], contains: [2, 2], starts_with: [2, 2], ends_with: [2, 2], lower: [1, 1], upper: [1, 1], trim: [1, 1],
  split: [2, 2], join: [1, 2], default: [2, 2], json: [1, 1], parse_json: [1, 1], keys: [1, 1], first: [1, 1], last: [1, 1],
  slice: [2, 3], raw: [1, 1],
  sum: [1, 1], min: [1, 20], max: [1, 20], avg: [1, 1], round: [1, 2], abs: [1, 1], number: [1, 1],
  pluck: [2, 2], where: [3, 3], unique: [1, 1], sort_by: [1, 2], group_by: [2, 2], groups: [2, 2], sum_of: [2, 2], range: [1, 1], concat: [1, 20], merge: [1, 20], values: [1, 1],
  replace: [3, 3], slug: [1, 1], gist: [1, 1],
  matches: [2, 4],
  difference: [2, 2], count: [3, 3], or: [1, 20], money: [2, 2], totals: [3, 4], xml: [1, 1], lines: [2, 2], cited: [2, 2], md_table: [1, 2], doc_text: [1, 2],
  today: [0, 0], now: [0, 0], at_zone: [2, 2], occurrences: [3, 3], next_occurrence: [2, 2], date: [1, 1], is_date: [1, 1], add_days: [2, 2], add_months: [2, 2], days_between: [2, 2], format_date: [2, 2], day: [1, 2],
  is_workday: [1, 1], add_workdays: [2, 2], workdays_between: [2, 2], add_workhours: [2, 2], workhours_between: [2, 2],
}
