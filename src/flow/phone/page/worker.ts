export const WORKER = `self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("OpenFlow needs you", { tag: "needs", renotify: true }))
})
self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((open) => open.length ? open[0].focus() : self.clients.openWindow("/")))
})
`
