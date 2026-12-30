// OpenFlow primitives (docs/UI.md). Import from "../ui". Web only: they render DOM elements styled by src/styles/*.css.
// Chrome is monochrome; a hue is always the state of a run. Controls are 44 px high on phones by themselves.
//
//   usePalette(): Palette & { scheme: "light" | "dark" }          colours for SVG or inline style; CSS has var(--panel), --plate,
//                                                                 --groove, --ink, --ink2, --on-ink, --hover, --rail, --running,
//                                                                 --waiting, --waiting-fill, --done, --failed, --sans, --mono
//   useNow(active?: boolean): number                              ticking clock
//
//   <Text size={12|13|15|18|24|32} weight={400|600|800} tone="ink|ink2|running|waiting|done|failed" mono lines={n} level={1|2|3} alert title>
//     size defaults to 15, weight to 400. `level` renders a heading. `alert` announces errors.
//   <Code label="Output" max={320}>{string}</Code>                 preformatted record text, always as text
//   <TextLink href="/runs" label?>text</TextLink>
//
//   <Button kind="primary|default|quiet|danger" small disabled busy title label pressed testID onPress={() => {}}>Save changes</Button>
//     kind defaults to "default". `label` is the accessible name when the text is not enough.
//   <Field label="Model" hint? error?>{one control}</Field>        wires label, hint and error to the control inside
//   <Input value onChange={(v: string) => {}} label? placeholder? inputMode? mono secret disabled readOnly autoFocus onEnter? />
//   <TextArea value onChange rows={4} label? mono placeholder? disabled readOnly />
//   <Select value options={[{ value, label }]} onChange label? disabled />
//   <Switch checked onChange={(v: boolean) => {}} label="Follow" />
//   <Segmented value options={[{ value, label }]} onChange label="View" />
//   <Menu label="Add step" items={[{ label, hint?, onSelect, disabled?, danger? }]} kind? small?>{trigger text}</Menu>
//   <Dialog open onClose title testID? sheet? wide?>…</Dialog>     focus trap and Escape; bottom sheet on phones or with `sheet`
//
//   <Status status="running" size={13} />                          mark plus word, in the state's hue
//   <StatusMark status="running" size={12} />                      the mark alone (give the word nearby)
//   <Row gap={8} wrap align="center" justify="start" grow>…</Row>  and <Stack gap={8} grow>…</Stack>
//   <Banner tone="info|waiting|failed" action?>text</Banner>
//   <Empty title body? action? />   <Loading lines={3} />   <LoadError error={apiError} />   <Problems problems={Problem[]} />
//   Toasts: const { say } = useFlow(); say("Saved.")   (the shell draws them)
export { usePalette } from "./use-palette.ts"
export { useNow } from "../api/use-now.ts"
export { Text, Code, TextLink, type TextProps } from "./text"
export { Button, type ButtonProps } from "./button"
export { Field, Input, TextArea, Switch } from "./field"
export { Select, type SelectOption } from "./select"
export { Segmented } from "./segmented"
export { Menu, type MenuItem } from "./menu"
export { Dialog } from "./dialog"
export { Status, StatusMark } from "./status"
export { Row, Stack } from "./row"
export { Banner, Empty, Loading, LoadError, Problems } from "./banner"
export { Toast } from "./toast"
