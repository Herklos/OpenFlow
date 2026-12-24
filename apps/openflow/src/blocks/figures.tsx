// A row of headline numbers, each with its name and a line about it.
export type FigureItem = { name: string; value: string; about?: string }

export function Figures({ items }: { items: FigureItem[] }) {
  return (
    <dl className={items.length === 4 ? "of-figures" : `of-figures n${items.length}`}>
      {items.map(({ name, value, about }, i) => <div key={`${name} ${i}`}><dt>{name}</dt><dd><b>{value}</b>{about ? <span>{about}</span> : null}</dd></div>)}
    </dl>
  )
}
