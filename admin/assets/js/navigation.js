(function () {
  const routePages = Object.freeze({
    dashboard: "/dashboard.html",
    analytics: "/analytics.html",
    schedules: "/schedule.html",
    blocking: "/website-blocking.html",
    "assign-device": "/website-assignment.html",
    employees: "/employee.html",
    devices: "/device.html",
    tickets: "/ticket.html",
    "audit-trail": "/audit-trail.html",
    settings: "/settings.html"
  });

  function hrefForRoute(route, hash = "") {
    const page = routePages[route] || routePages.dashboard;
    return `${page}${hash ? `#${hash.replace(/^#/, "")}` : ""}`;
  }

  window.LOCTIV_NAVIGATION = Object.freeze({
    hrefForRoute,
    routePages
  });
})();
