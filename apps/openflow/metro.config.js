// OpenFlow shares OpenBoard's theme, UI primitives and web stubs: the resolver and minifier come from its metro config.
const { getDefaultConfig } = require("expo/metro-config")
const path = require("path")
const shared = require("../openboard/metro.config.js")

const config = getDefaultConfig(__dirname)
config.watchFolders = [...new Set([
  ...(config.watchFolders || []),
  path.join(__dirname, "../openboard"),
  path.join(__dirname, "../../packages/api"),
  path.join(__dirname, "../../src/flow"),
])]
config.resolver.resolveRequest = shared.resolver.resolveRequest
config.transformer.minifierConfig = shared.transformer.minifierConfig

module.exports = config
