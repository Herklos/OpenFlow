// What a project declares beside its flows: screens, domains, records and the config.
import type { Budget, OnOver, FlowEdge, FlowNode, Format, InputSpec, Look, Trigger } from "./nodes.ts"
import type { Json } from "./json.ts"
import type { WorkCalendar } from "../calendar/work.ts"
import type { RunStatus } from "./runtime.ts"

// ---- screens: ways to follow work, on a flow or on a domain (.flows/domains/<name>.yaml) ---------------------
export type BoardColumn = { id: string; title?: string; status?: RunStatus[]; nodes?: string[]; when?: string }
export type Screen = { id: string; title?: string; flows?: string[] } & (
  | { type: "graph"; flow?: string }
  | { type: "board"; columns: BoardColumn[]; card?: ValueColumn[] }
  | { type: "timeline"; days: number }
  | { type: "table"; columns: ValueColumn[] }
  | { type: "needs" }
  | { type: "connectors" }
  | { type: "metrics"; days: number }
  /** Numbers over the records of one kind, and the same number per group or period. */
  | { type: "figures"; kind: string; where?: string; figures: Figure[]; by?: { field: string; every?: Period }; measure: Measure }
  /** A page to start a flow from. `flow` is needed in a domain with more than one flow. */
  | { type: "form"; flow?: string; intro?: string; submit?: string }
  /** What runs wrote, read as pages. `value` is an expression; runs where it is null or fails are left out. */
  | { type: "documents"; value: string; name?: string; format?: Format }
  /** Runs on the day `date` gives (default: the day they were created), and what schedules will start. */
  | { type: "calendar"; date?: string }
  /** Other screens of the same owner side by side. A dashboard cannot hold a dashboard or a form. */
  | { type: "dashboard"; blocks: DashboardBlock[] }
  | { type: "records"; kind: string; view: RecordView; group_by?: string; date_field?: string; /** A calendar: the date field a record lasts to. */ until?: string; columns?: string[]; where?: string }
)
/** `value` is an expression over run, nodes and inputs. */
export type ValueColumn = Look & { title: string; value: string }
export type DashboardBlock = { screen: string; width: "full" | "half" | "third" }
export type RecordView = "board" | "table" | "calendar" | "tree"

// ---- records: .flows/kinds/<kind>.yaml describes them, .flows/records/<kind>/<id>.md holds one each -----------
/** `deadline`: a date field whose day an open record should not pass. A record past it is shown as late. */
export type FieldSpec = (InputSpec & { deadline?: boolean; /** Named by `repeat.every`. */ rhythm?: true; share_of?: ShareOf; /** The text field of the record that says the unit; `unit` stands where it is empty. */ unit_from?: string }) | { type: "link"; kind: string; title?: string; many?: boolean; description?: string; required?: boolean; personal?: boolean; like?: boolean }
/** On a number field: the records that link to the same record through `link` never hold more of it, together, than that record's `field`. */
export type ShareOf = { link: string; field: string; except?: string[] }
/** `repeat:` of a kind: the fields with the first date, the rhythm and an optional last day. */
export type Repeat = { from: string; every: string; until?: string }
export type RecordStatus = { id: string; title?: string; done?: boolean }
export type KindDef = { version: 1; name: string; title?: string; description?: string; prefix: string; statuses: RecordStatus[]; fields: Record<string, FieldSpec>; title_field: string; /** The title and body of every record are about a person. */ personal?: ("title" | "body")[]; /** How long a record is kept, counted from `after`: `updated`, `status` (since it was done) or a date field. */ keep_for_days?: number; after?: string; repeat?: Repeat }
export type LoadedKind = { name: string; file: string; def?: KindDef; problems: Problem[]; hash: string }
export type FlowRecord = { id: string; kind: string; title: string; status: string; fields: Record<string, Json>; body: string; created_at: string; updated_at: string; /** The run, or `owner`, that wrote it last. */ updated_by: string; hash: string }

export type ScreenType = Screen["type"]
export type DomainDef = { version: 1; name: string; title?: string; description?: string; color?: string; flows: string[]; screens: Screen[]; budget?: { day_cost_usd?: number }; timezone?: string }
export type LoadedDomain = { name: string; file: string; def?: DomainDef; problems: Problem[]; hash: string }

export type FlowDef = {
  version: 1
  name: string
  title?: string
  description?: string
  inputs: Record<string, InputSpec>
  concurrency: number
  timeout_ms?: number
  budget?: Budget
  triggers: Trigger[]
  /** Set on the definition a run pins, from the config, so a replay counts the same days. */
  calendar?: WorkCalendar
  /** The zone of the flow's domain; on the definition a run pins, the one the run goes by. */
  timezone?: string
  /** The kinds that repeat, on the definition a run pins. */
  repeats?: Record<string, Repeat>
  /** Runs with the same value of `key` go on one after another, or with `skip` the later ones are not started. */
  one_at_a_time?: { key: string; else: "wait" | "skip" }
  /** Default: one `graph` screen. */
  screens?: Screen[]
  /** Expressions or templates over node outputs. Default: outputs of the nodes with no outgoing forward edge. */
  outputs?: Record<string, Json>
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export type Problem = { path: string; message: string; severity: "error" | "warning"; line?: number; column?: number; /** When it is not the file that was asked about. */ file?: string }
export type LoadedFlow = { name: string; file: string; def?: FlowDef; problems: Problem[]; hash: string }

// ---- knowledge: named sources searched by words -------------------------------------------------------------
export type KnowledgeSource = { paths: string[] } | { kind: string; where?: string; /** The only fields that are read, `body` among them. Left out: all. */ fields?: string[] } | { runs: string }

// ---- project config: .flows/config.yaml --------------------------------------------------------------------
export type ProviderConfig =
  | { type: "opencode"; model?: string; agent?: string; url?: string; password_env?: string; bin?: string }
  | { type: "command"; command: string[]; model?: string; prompt: "stdin" | "arg"; result: "text" | "json"; result_path?: string; session_path?: string; cost_path?: string; resume_args?: string[]; env: Record<string, string>; sandbox: boolean }
  | { type: "mock"; model?: string; script?: string; /** How many items each array of a made-up reply has; none by default. */ items?: number; /** What each reply says it cost. */ cost_usd?: number }

/** `path` is taken from the project folder; `~/` is the home folder. */
/** Somebody who answers questions. `login` is their account on this machine; `manage` lets them change flows and settings on the page. */
export type Person = { name?: string; groups: string[]; login?: string; manage?: boolean }
export type Repository = { path: string; base_branch?: string }

export type FlowsConfig = {
  version: 1
  /** Runs and executions across every flow of this instance. */
  max_runs: number
  max_executions: number
  default_provider?: string
  providers: Record<string, ProviderConfig>
  families: { contains: string; family: string }[]
  /** What `independent_of` asks when a flow does not say: another maker (the default), or only another model. */
  independence?: "maker" | "model"
  worktrees_dir?: string
  base_branch?: string
  /** Other git repositories a node may work in, by name. */
  repositories?: Record<string, Repository>
  /** Who answers, by id. Without it there is one owner and nobody is told apart. */
  people?: Record<string, Person>
  runs: { keep_days: number }
  sandbox: { network: "allow" | "deny"; env_allow: string[]; deny_read: string[]; allow_read: string[] }
  web: { port?: number }
  /** Programs that read and write documents, over the ones found on the machine. */
  converters?: Record<string, string[]>
  /** Names usable as an agent node's `model`. The first is the model, the others its fallbacks. */
  models?: Record<string, string[]>
  /** `day_cost_usd` counts every run started or resumed since local midnight. */
  limits?: { run_cost_usd?: number; run_tokens?: number; /** All the runs that triggers started one after another, with the first. */ chain_cost_usd?: number; day_cost_usd?: number; /** Per provider id, such as `xai`. */ day_cost_by_provider?: Record<string, number>; unpriced?: "ask" | "allow"; on_over?: OnOver; /** The part of a daily cap that sends `limit_near`. 0 is never. */ warn_at?: number }
  notify?: Notify[]
  /** `22:00-07:00`: notifications wait until it is over. Due dates do not. */
  quiet?: string
  /** While a run works, the computer does not fall asleep by itself. */
  keep_awake?: boolean
  /** Such as `Europe/Paris`. Left out: the machine's. */
  timezone?: string
  /** Working days, for `2wd` and the workday functions. Left out: Monday to Friday. */
  calendar?: WorkCalendar
  connections?: Record<string, Connection>
  knowledge?: Record<string, KnowledgeSource>
  /** A secret comes from the environment or from .flows/secrets.env, which git ignores. It is read as `secret.<name>`. */
  secrets?: Record<string, { env: string }>
}
export type HttpToolArgument = { type: "string" | "number" | "integer" | "boolean" | "object" | "array"; description?: string; required?: boolean }
/** `{name}` in `path` takes the argument of that name; the others go into the query, or into a JSON body. */
export type HttpTool = { name: string; description?: string; method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE"; path: string; arguments: Record<string, HttpToolArgument>; /** Left out: GET and HEAD read, the others write. */ effect?: "read" | "write" }
export type Connection = { title?: string; timeout_ms?: number } & (
  | { type: "http"; base_url: string; headers: Record<string, string>; /** What an agent may call. */ tools?: HttpTool[] }
  | { type: "mcp"; url: string; headers: Record<string, string> }
  | { type: "mcp"; command: string[]; env: Record<string, string>; sandbox: boolean }
)
export type NotifyOn = "needs" | "failed" | "succeeded" | "paused" | "digest" | "limit_near" | "restarted"
export type Notify = { on: NotifyOn[]; flows?: string[]; /** `HH:MM`, when the digest goes out. */ at?: string } & ({ command: string[] } | { url: string; secret_env?: string })

export type FigureAs = "count" | "sum" | "average" | "min" | "max"
/** `of` is a field; `count` takes none. */
export type Measure = { of?: string; as: FigureAs }
export type Figure = Measure & { title: string; where?: string }
export type Period = "week" | "month" | "quarter" | "year"
