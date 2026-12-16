/* Astute board prototype — seeded data + interactions. No dependencies. */
(() => {
  "use strict";

  const STORAGE_KEY = "astute-board-proto-v1";
  const VERSION = 3;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  const DAY = 86400000;
  let seq = 0;
  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

  const today = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  };
  const addDays = (n) => {
    const d = today();
    d.setDate(d.getDate() + n);
    return d;
  };
  const isoDay = (n) => {
    const d = addDays(n);
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${day}`;
  };
  const isoAt = (offsetDays, hour = 9) => {
    const d = addDays(offsetDays);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const parseDay = (s) => {
    const [y, m, d] = String(s).split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const dayDiff = (s) => Math.round((parseDay(s) - today()) / DAY);
  const fmtShort = (s) => parseDay(s).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const weekday = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: "short" });

  function dueInfo(card) {
    if (!card.due) return null;
    const diff = dayDiff(card.due);
    if (card.done) return { label: fmtShort(card.due), cls: "due-done" };
    if (diff < 0) return { label: `Overdue · ${fmtShort(card.due)}`, cls: "due-over" };
    if (diff === 0) return { label: "Today", cls: "due-today" };
    if (diff === 1) return { label: "Tomorrow", cls: "due-today" };
    if (diff > 1 && diff < 7) return { label: weekday(card.due), cls: "" };
    if (diff >= 7 && diff < 14) return { label: `Next ${weekday(card.due)}`, cls: "" };
    return { label: fmtShort(card.due), cls: "" };
  }

  function timeAgo(isoString) {
    const then = new Date(isoString);
    const mins = Math.max(0, Math.round((Date.now() - then.getTime()) / 60000));
    if (mins < 2) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const diff = Math.round((today() - new Date(then.getFullYear(), then.getMonth(), then.getDate())) / DAY);
    if (diff === 1) return "Yesterday";
    if (diff < 7) return `${diff}d ago`;
    return then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  const initials = (name) =>
    String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const sortByOrder = (list) => list;

  const people = {
    jd: { id: "u-jd", name: "Judge Demo", email: "judge@todoapp.demo" },
    maya: { id: "u-maya", name: "Maya Chen", email: "maya@studio.example" },
    priya: { id: "u-priya", name: "Priya Kapoor", email: "priya@northstar.example" },
    theo: { id: "u-theo", name: "Theo Silva", email: "theo@studio.example" },
    noah: { id: "u-noah", name: "Noah Price", email: "noah@freelance.example" },
  };
  const member = (person, role) => ({ ...person, role });

  function card(id, title, opts = {}) {
    return {
      id,
      title,
      notes: opts.notes || "",
      priority: opts.priority || 0,
      due: opts.due || null,
      repeat: opts.repeat || "",
      done: !!opts.done,
      subtasks: (opts.subtasks || []).map(([text, done], index) => ({
        id: `${id}-s${index + 1}`,
        title: text,
        done: !!done,
      })),
      createdAt: isoAt(opts.created ?? -12, 9),
      updatedAt: isoAt(opts.updated ?? -1, 14),
    };
  }

  function activity(who, action, target, hours) {
    return { id: uid("act"), who, action, target, at: hoursAgo(hours) };
  }

  function list(id, name, cards, shares = []) {
    return { id, name, cards, shares: shares.map((s) => ({ ...s, token: s.token || uid("lst") })) };
  }

  function seedBoards() {
    return [
      {
        id: "b-personal",
        name: "Personal",
        ownerId: people.jd.id,
        members: [member(people.jd, "owner")],
        createdAt: isoAt(-40),
        access: null,
        lists: [
          list("l-p-today", "Today", [
            card("c-p-passport", "Renew passport", {
              notes: "Book the central office, bring the old passport and two photos. Pay the express fee if the queue is long.",
              priority: 1,
              due: isoDay(0),
              subtasks: [["Book appointment", true], ["Print photo sheet", false], ["Fill DS-82 form", false]],
              updated: 0,
            }),
            card("c-p-budget", "Plan December budget", {
              notes: "Audit subscriptions, set the holiday cap, then move whatever is left to savings.",
              priority: 2,
              due: isoDay(1),
              repeat: "monthly",
              subtasks: [["Audit subscriptions", true], ["Set gift budget", false], ["Transfer savings", false]],
            }),
            card("c-p-ada", "Call Ada about the website copy", {
              priority: 3,
              due: isoDay(2),
              subtasks: [["Collect the old copy", true], ["Send a one-page outline", false]],
            }),
            card("c-p-tires", "Order winter tires", {
              notes: "The garage quoted 640 for four. Ask about seasonal storage before paying.",
              priority: 1,
              due: isoDay(-2),
              repeat: "yearly",
            }),
          ]),
          list("l-p-week", "This week", [
            card("c-p-deepwork", "Read Deep Work, chapter 4", {
              priority: 3,
              due: isoDay(4),
              subtasks: [["Highlight the shutdown ritual", false]],
            }),
            card("c-p-dentist", "Book dentist follow-up", {
              priority: 3,
              due: isoDay(5),
              repeat: "yearly",
            }),
            card("c-p-pantry", "Restock the pantry", {
              priority: 3,
              due: isoDay(1),
              subtasks: [["Oats", true], ["Coffee", false], ["Olive oil", false]],
            }),
          ]),
          list("l-p-someday", "Someday", [
            card("c-p-spanish", "Start Spanish lessons again", {
              notes: "Twenty minutes a day is more realistic than a weekly class right now.",
              priority: 0,
            }),
            card("c-p-chair", "Refinish the reading chair", {
              notes: "Sand, stain walnut, replace the webbing.",
              priority: 3,
            }),
          ]),
          list("l-p-done", "Done", [
            card("c-p-invoices", "File November receipts", {
              priority: 3,
              due: isoDay(-1),
              done: true,
              subtasks: [["Fuel", true], ["Software", true], ["Parking", true]],
            }),
            card("c-p-dentist-old", "Book dentist appointment", {
              priority: 2,
              due: isoDay(-4),
              done: true,
            }),
          ]),
        ],
        activity: [
          { id: uid("act"), who: "Judge Demo", action: "completed", target: "File November receipts", at: hoursAgo(3) },
          { id: uid("act"), who: "Judge Demo", action: "moved", target: "Read Deep Work, chapter 4 to This week", at: hoursAgo(19) },
          { id: uid("act"), who: "Judge Demo", action: "added a subtask to", target: "Renew passport", at: hoursAgo(26) },
          { id: uid("act"), who: "Judge Demo", action: "created", target: "Personal", at: isoAt(-40) },
        ],
        trashed: [
          { id: uid("tr"), type: "card", name: "Old gym membership", listId: "l-p-someday", at: hoursAgo(30), card: card("c-p-gym", "Old gym membership", { done: true, priority: 3, due: isoDay(-9) }) },
        ],
      },
      {
        id: "b-work",
        name: "Work",
        ownerId: people.jd.id,
        members: [member(people.jd, "owner"), member(people.maya, "editor"), member(people.theo, "viewer")],
        createdAt: isoAt(-72),
        access: null,
        lists: [
          list("l-w-inbox", "Inbox", [
            card("c-w-invite", "Reply to partner invite", { priority: 2, due: isoDay(0), notes: "Confirm the date, ask who else is speaking, and check the travel budget." }),
            card("c-w-hardening", "Review API hardening checklist", {
              priority: 1,
              due: isoDay(2),
              subtasks: [["Rotate keys", true], ["Audit webhooks", true], ["Rate-limit login", false], ["Re-run audit script", false]],
            }),
            card("c-w-lunch", "Book team lunch", { priority: 3, due: isoDay(3) }),
          ]),
          list("l-w-doing", "Doing", [
            card("c-w-roadmap", "Draft Q1 roadmap", {
              notes: "Three bets: board access, reminders, and the offline shell. Keep each one to a single paragraph.",
              priority: 1,
              due: isoDay(1),
              subtasks: [["Collect requests", true], ["Group the bets", true], ["Write the short version", true], ["Review with Maya", false], ["Publish", false]],
            }),
            card("c-w-export", "Fix CSV export edge case", {
              notes: "Quoted values with commas and CRLF endings are breaking the parser on older Excel builds.",
              priority: 2,
              due: isoDay(-1),
              subtasks: [["Reproduce", true], ["Add fixture", false]],
            }),
            card("c-w-onboarding", "Tighten onboarding copy", { priority: 3, due: isoDay(2) }),
          ]),
          list("l-w-review", "Review", [
            card("c-w-changelog", "Ship changelog 2.4", { priority: 2, due: isoDay(0) }),
            card("c-w-a11y", "Keyboard pass on the board view", {
              priority: 1,
              due: isoDay(1),
              subtasks: [["Card drawer", true], ["Column menus", false], ["Drag fallback", false]],
            }),
          ]),
          list("l-w-shipped", "Shipped", [
            card("c-w-sso", "SSO fallback for invited members", { done: true, priority: 1, due: isoDay(-3), subtasks: [["Test"], ["Docs"]] }),
            card("c-w-backup", "Weekly database backup check", { done: true, priority: 3, due: isoDay(-1), repeat: "weekly" }),
          ]),
        ],
        activity: [
          { id: uid("act"), who: "Maya Chen", action: "moved", target: "Draft Q1 roadmap to Doing", at: hoursAgo(2) },
          { id: uid("act"), who: "Theo Silva", action: "completed", target: "Weekly database backup check", at: hoursAgo(20) },
          { id: uid("act"), who: "Judge Demo", action: "set high priority on", target: "Keyboard pass on the board view", at: hoursAgo(27) },
          { id: uid("act"), who: "Maya Chen", action: "joined", target: "Work as an editor", at: hoursAgo(51) },
        ],
        trashed: [
          { id: uid("tr"), type: "card", name: "Migrate analytics events", listId: "l-w-inbox", at: hoursAgo(44), card: card("c-w-analytics", "Migrate analytics events", { priority: 3 }) },
        ],
      },
      {
        id: "b-launch",
        name: "Launch week",
        ownerId: people.jd.id,
        members: [member(people.jd, "owner"), member(people.priya, "editor"), member(people.maya, "editor"), member(people.theo, "viewer")],
        createdAt: isoAt(-10),
        access: null,
        lists: [
          list("l-l-before", "Before", [
            card("c-l-press", "Finalize the press kit", {
              notes: "Two screenshots, the one-paragraph story, founder headshot, and the demo link.",
              priority: 1,
              due: isoDay(0),
              subtasks: [["Screenshots", true], ["Story", true], ["Headshot", true], ["Demo link", true], ["Legal review", false], ["Zip and send", false]],
            }),
            card("c-l-embargo", "Send embargoed pitch", {
              priority: 1,
              due: isoDay(0),
              subtasks: [["Build the list", true], ["Personalize the top ten", false], ["Schedule for 7am", false]],
            }),
            card("c-l-demo", "Rehearse the five-minute demo", {
              notes: "Open on the messy board, drag one card, finish on the tally. No more than three clicks before the first card moves.",
              priority: 2,
              due: isoDay(1),
            }),
          ]),
          list("l-l-day", "Launch day", [
            card("c-l-status", "Publish the status page note", { priority: 2, due: isoDay(2) }),
            card("c-l-support", "Staff the support rota", { priority: 2, due: isoDay(1) }),
            card("c-l-post", "Post the launch thread", {
              notes: "Lead with the before and after board. Tag the design partner, not the tools.",
              priority: 3,
              due: isoDay(2),
            }),
          ]),
          list("l-l-after", "After", [
            card("c-l-retro", "Run the launch retro", { priority: 3, due: isoDay(6), repeat: "weekly" }),
            card("c-l-thanks", "Thank the early adopters", { priority: 0, due: isoDay(4) }),
            card("c-l-freeze", "Freeze the build", { priority: 2, due: isoDay(0), done: true }),
          ]),
        ],
        activity: [
          { id: uid("act"), who: "Priya Kapoor", action: "checked two subtasks on", target: "Finalize the press kit", at: hoursAgo(1) },
          { id: uid("act"), who: "Judge Demo", action: "moved", target: "Freeze the build to After", at: hoursAgo(5) },
          { id: uid("act"), who: "Theo Silva", action: "joined", target: "Launch week as a viewer", at: hoursAgo(48) },
          { id: uid("act"), who: "Judge Demo", action: "created", target: "Launch week", at: isoAt(-10) },
        ],
        trashed: [],
      },
      {
        id: "b-website",
        name: "Website redesign",
        ownerId: people.maya.id,
        members: [member(people.maya, "owner"), member(people.jd, "editor"), member(people.theo, "viewer")],
        createdAt: isoAt(-25),
        access: null,
        lists: [
          list("l-r-backlog", "Backlog", [
            card("c-r-sitemap", "Map the new sitemap", {
              priority: 2,
              due: isoDay(3),
              subtasks: [["Audit current pages", true], ["Draft the new tree", true], ["Check redirects", false], ["Review with Maya", false], ["Lock", false]],
            }),
            card("c-r-copy", "Rewrite the about page", { priority: 3, due: isoDay(5) }),
            card("c-r-photos", "Art-direct the team photos", { priority: 0 }),
          ]),
          list(
            "l-r-design",
            "Design",
            [
              card("c-r-home", "Homepage concept, round 2", {
                notes: "Keep the tally. Drop the carousel. The first screen should look like a working board, not a marketing page.",
                priority: 1,
                due: isoDay(1),
                subtasks: [["Sketch", true], ["Hi-fi", true], ["Mobile", true], ["Review", false]],
              }),
              card("c-r-mobile", "Mobile navigation prototype", { priority: 2, due: isoDay(2) }),
              card("c-r-tokens", "Lock type and color tokens", {
                priority: 2,
                due: isoDay(-1),
                subtasks: [["Type scale", true], ["Navy ramp", true], ["Contrast check", false]],
              }),
            ],
            [{ ...member(people.noah, "viewer"), token: "lst_design_7f2a" }]
          ),
          list("l-r-build", "Build", [
            card("c-r-components", "Build the case study component", {
              priority: 1,
              due: isoDay(4),
              subtasks: [["Markup", true], ["Responsive rules", false], ["Motion", false], ["Content pass", false]],
            }),
            card("c-r-a11y", "Contrast pass on the new palette", { priority: 2, due: isoDay(2) }),
          ]),
          list("l-r-live", "Live", [
            card("c-r-qa", "QA the staging build", { done: true, priority: 2, due: isoDay(-2) }),
            card("c-r-redirects", "Set up redirects", { done: true, priority: 3, due: isoDay(-1), subtasks: [["Old blog"], ["Pricing"]] }),
          ]),
        ],
        activity: [
          { id: uid("act"), who: "Maya Chen", action: "shared", target: "Design with Noah Price as a viewer", at: hoursAgo(4) },
          { id: uid("act"), who: "Judge Demo", action: "joined", target: "Website redesign as an editor", at: hoursAgo(21) },
          { id: uid("act"), who: "Maya Chen", action: "moved", target: "Homepage concept, round 2 to Design", at: hoursAgo(28) },
          { id: uid("act"), who: "Theo Silva", action: "completed", target: "QA the staging build", at: hoursAgo(52) },
        ],
        trashed: [
          { id: uid("tr"), type: "card", name: "Old logo explorations", listId: "l-r-backlog", at: hoursAgo(70), card: card("c-r-logo", "Old logo explorations", { priority: 0 }) },
        ],
      },
      {
        id: "b-newsletter",
        name: "Client newsletter",
        ownerId: people.maya.id,
        members: [member(people.maya, "owner")],
        createdAt: isoAt(-6),
        access: { type: "guest", listId: "l-n-draft", role: "editor", owner: "Maya Chen" },
        lists: [
          list("l-n-draft", "Draft", [
            card("c-n-intro", "Tighten the intro", {
              priority: 2,
              due: isoDay(1),
              subtasks: [["Cut the first paragraph", true], ["Add the number", false]],
            }),
            card("c-n-links", "Check the outbound links", { priority: 3, due: isoDay(0) }),
            card("c-n-subject", "Pick the subject line", { priority: 1, due: isoDay(1) }),
            card("c-n-legal", "Footer privacy note", { done: true, priority: 3, due: isoDay(-1) }),
          ]),
        ],
        activity: [
          { id: uid("act"), who: "Maya Chen", action: "shared", target: "Draft with you as a guest", at: hoursAgo(12) },
          { id: uid("act"), who: "Maya Chen", action: "created", target: "Client newsletter", at: isoAt(-6) },
        ],
        trashed: [],
      },
    ];
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && saved.version === VERSION && Array.isArray(saved.boards) && saved.boards.length) {
        return {
          boards: saved.boards,
          activeBoardId: saved.activeBoardId,
          archivedBoards: Array.isArray(saved.archivedBoards) ? saved.archivedBoards : [],
        };
      }
    } catch (err) {
      /* seed below */
    }
    return { boards: seedBoards(), activeBoardId: "b-personal", archivedBoards: [] };
  }

  const saved = load();
  const state = {
    boards: saved.boards,
    activeBoardId: saved.activeBoardId,
    archivedBoards: saved.archivedBoards || [],
    justDoneId: null,
    modalReturnFocus: null,
    paletteReturnFocus: null,
    scrollToListId: null,
    filter: "all",
    sort: "manual",
    query: "",
    theme: localStorage.getItem("theme") === "light" ? "light" : "dark",
    quickAddListId: null,
    newListOpen: false,
    focusQuickAdd: false,
    focusNewList: false,
    openCardId: null,
    lastFocus: null,
    dragOrigin: null,
    dragGhost: null,
    dragTarget: null,
    paletteIndex: 0,
    paletteItems: [],
    toastTimer: null,
    toastAction: null,
    suppressClickUntil: 0,
  };

  function save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: VERSION,
          boards: state.boards,
          activeBoardId: state.activeBoardId,
          archivedBoards: state.archivedBoards,
        })
      );
    } catch (err) {
      /* storage can be unavailable; the prototype still works in memory */
    }
  }

  const board = () => state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0];
  const isGuest = (b = board()) => b?.access?.type === "guest";
  const isBoardOwner = (b = board()) => b?.ownerId === people.jd.id;

  function roleOnBoard(b = board()) {
    if (!b) return null;
    if (b.ownerId === people.jd.id) return "owner";
    if (b.access?.type === "guest") return b.access.role || "editor";
    return memberOf(b, people.jd.id)?.role || null;
  }

  function canEditCards(b = board()) {
    const role = roleOnBoard(b);
    return role === "owner" || role === "editor";
  }

  function visibleLists(b = board()) {
    if (!b) return [];
    if (isGuest(b)) return b.lists.filter((l) => l.id === b.access.listId);
    return b.lists;
  }

  function allCards(b = board()) {
    return visibleLists(b).flatMap((l) => l.cards);
  }

  function openCount(b = board()) {
    return allCards(b).filter((c) => !c.done).length;
  }

  function myBoards() {
    return state.boards.filter((b) => b.ownerId === people.jd.id);
  }

  function sharedBoards() {
    return state.boards.filter((b) => b.ownerId !== people.jd.id);
  }

  function findCard(cardId, b = board()) {
    for (const l of visibleLists(b)) {
      const index = l.cards.findIndex((c) => c.id === cardId);
      if (index !== -1) return { card: l.cards[index], list: l, index };
    }
    return null;
  }

  function memberOf(b, personId) {
    return (b.members || []).find((m) => m.id === personId);
  }

  function log(action, target) {
    const b = board();
    if (!b) return;
    b.activity = b.activity || [];
    b.activity.unshift({ id: uid("act"), who: "Judge Demo", action, target, at: new Date().toISOString() });
    b.activity = b.activity.slice(0, 60);
  }

  function touch(card) {
    card.updatedAt = new Date().toISOString();
  }

  const icons = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="14" rx="1"/><path d="M8 3v5M16 3v5M4 11h16"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
    subtasks: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 6 2 2 4-4M4 14l2 2 4-4M14 6h6M14 14h6M14 20h6"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    activity: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.5-5 6-5s6 2 6 5"/><path d="M16 5a3 3 0 0 1 0 6M17 15c2.3.4 4 2.1 4 5"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 8a3 3 0 1 0-2.8-4"/><path d="M9 16a3 3 0 1 0 2.8 4"/><path d="m8 10 8 4"/><path d="m16 10-8 4"/><circle cx="18" cy="7" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
    upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9M7 14l5-5 5 5M4 4h16"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="1"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h8M8 18h4M4 4v16M2 18l2 2 2-2"/></svg>',
    key: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2M14 9l2 2"/></svg>',
  };

  const initialsOf = (name) => initials(name) || "?";

  function render() {
    renderSidebar();
    renderHeader();
    renderBoard();
    if (state.openCardId) renderDrawer();
  }

  function renderBehind() {
    renderSidebar();
    renderHeader();
    renderBoard();
  }

  function boardItemHTML(b) {
    const guest = b.access?.type === "guest";
    const shared = b.ownerId !== people.jd.id;
    const cls = guest ? "guest" : shared ? "shared" : "";
    const active = b.id === state.activeBoardId;
    return `
      <button class="board-item" type="button" data-board-id="${esc(b.id)}" aria-current="${active}">
        <span class="board-glyph ${cls}" aria-hidden="true">${esc(b.name.slice(0, 1).toUpperCase())}</span>
        <span class="board-item-name">${esc(b.name)}</span>
        <span class="board-item-count" title="${openCount(b)} open cards">${openCount(b)}</span>
      </button>`;
  }

  function renderSidebar() {
    const own = myBoards();
    const shared = sharedBoards();
    $("#board-nav").innerHTML = own.length
      ? own.map(boardItemHTML).join("")
      : '<p class="modal-note" style="padding:8px 9px">No boards yet.</p>';
    $("#shared-nav").innerHTML = shared.map(boardItemHTML).join("");
    $("#shared-section").classList.toggle("hidden", shared.length === 0);
  }

  function avatarHTML(person, extraClass = "") {
    const role = person.role ? ` · ${person.role}` : "";
    return `<span class="avatar ${extraClass}" title="${esc(person.name + role)}" aria-label="${esc(person.name + role)}">${esc(initialsOf(person.name))}</span>`;
  }

  function matchesQuery(card, query) {
    if (!query) return true;
    const haystack = `${card.title} ${card.notes} ${card.subtasks.map((s) => s.title).join(" ")}`.toLowerCase();
    return haystack.includes(query);
  }

  function matchesFilter(card) {
    if (state.filter === "open") return !card.done;
    if (state.filter === "done") return card.done;
    return true;
  }

  function displayedCards(l) {
    const query = state.query.trim().toLowerCase();
    let cards = l.cards.filter((c) => matchesFilter(c) && matchesQuery(c, query));
    if (state.sort === "due") {
      cards = cards.slice().sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        if (!a.due && !b.due) return 0;
        if (!a.due) return 1;
        if (!b.due) return -1;
        return a.due.localeCompare(b.due);
      });
    } else if (state.sort === "priority") {
      cards = cards.slice().sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return (a.priority || 9) - (b.priority || 9);
      });
    }
    return cards;
  }

  function renderHeader() {
    const b = board();
    if (!b) return;
    const guest = isGuest(b);
    const lists = visibleLists(b);
    const cards = allCards(b);
    const open = cards.filter((c) => !c.done).length;
    const done = cards.length - open;
    const query = state.query.trim();
    const base = cards.filter((c) => matchesQuery(c, query.toLowerCase()));
    const counts = {
      all: base.length,
      open: base.filter((c) => !c.done).length,
      done: base.filter((c) => c.done).length,
    };
    const guestsOnly = guest ? b.lists.find((l) => l.id === b.access.listId) : null;

    $("#board-tally strong").textContent = open;
    $("#board-title").textContent = b.name;
    $("#guest-pill").classList.toggle("hidden", !guest);
    let meta = guest
      ? `Guest access · ${guestsOnly?.name || "one list"} · ${open} open`
      : `${open} open · ${plural(lists.length, "list", "lists")} · ${done} done`;
    if (query) meta += ` · ${counts.all} ${counts.all === 1 ? "match" : "matches"}`;
    $("#board-meta").textContent = meta;

    const peopleToShow = guest ? b.members.filter((m) => m.role === "owner") : b.members;
    const shown = peopleToShow.slice(0, 4);
    const rest = peopleToShow.length - shown.length;
    $("#board-people").innerHTML =
      shown.map((m) => avatarHTML(m)).join("") +
      (rest > 0 ? `<span class="avatar avatar-more" title="${rest} more">+${rest}</span>` : "");

    const shareBtn = $("#share-board-btn");
    shareBtn.textContent = guest ? "List access" : "Share";
    shareBtn.title = guest ? "You have access to one list only" : "Share this board or a single list";

    const owner = isBoardOwner(b);
    $("#add-list-btn").classList.toggle("hidden", !owner);
    $("#board-menu").classList.toggle("hidden", !owner);

    $$("#filter-tabs button").forEach((btn) => {
      const f = btn.dataset.filter;
      btn.setAttribute("aria-pressed", String(f === state.filter));
      const count = $("span", btn);
      if (count) count.textContent = counts[f] ?? 0;
    });
    const sortLabels = { manual: "Manual", due: "Due date", priority: "Priority" };
    $("#sort-btn").textContent = `Sort: ${sortLabels[state.sort]}`;
    $("#sort-btn").title = state.sort === "manual" ? "Cards can be dragged" : "Switch to Manual to drag cards";
    document.title = `${b.name} · Astute board`;
  }

  function cardHTML(c, l) {
    const due = dueInfo(c);
    const editable = canEditCards();
    const total = c.subtasks.length;
    const doneSubs = c.subtasks.filter((s) => s.done).length;
    const prio = c.priority ? `<span class="card-tag prio-label p${c.priority}">${c.priority === 1 ? "High" : c.priority === 2 ? "Medium" : "Low"}</span>` : "";
    const dueTag = due ? `<span class="card-tag ${due.cls}">${icons.calendar}${esc(due.label)}</span>` : "";
    const repeatTag = c.repeat ? `<span class="card-tag" title="Repeats ${esc(c.repeat)}">${icons.repeat}${esc(c.repeat)}</span>` : "";
    const subTag = total
      ? `<span class="card-tag subtasks ${doneSubs === total ? "is-complete" : ""}" title="${doneSubs} of ${total} subtasks done">${icons.subtasks}${doneSubs}/${total}</span>`
      : "";
    const notes = c.notes ? `<p class="card-notes">${esc(c.notes)}</p>` : "";
    const label = [
      c.title,
      c.done ? "Done." : "",
      c.priority === 1 ? "High priority." : c.priority === 2 ? "Medium priority." : c.priority === 3 ? "Low priority." : "",
      due ? `${due.label}.` : "",
      c.repeat ? `Repeats ${c.repeat}.` : "",
      total ? `${doneSubs} of ${total} subtasks done.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `
      <article class="card ${c.done ? "done" : ""} ${c.priority ? `prio-${c.priority}` : ""} ${state.justDoneId === c.id ? "just-done" : ""} ${editable ? "" : "readonly"}"
        data-card-id="${esc(c.id)}" tabindex="0" aria-label="${esc(label)}">
        <div class="card-title-row">
          <h3 class="card-title">${esc(c.title)}</h3>
          <button class="card-check" type="button" data-check-card="${esc(c.id)}"
            aria-pressed="${c.done}" aria-label="${c.done ? "Mark open" : "Mark complete"}: ${esc(c.title)}"
            ${editable ? "" : "disabled"}>
            ${icons.check}
          </button>
        </div>
        ${notes}
        <div class="card-meta">${prio}${dueTag}${repeatTag}${subTag}</div>
      </article>`;
  }

  function quickAddHTML(l) {
    return `
      <form class="quick-add" id="quick-add-form" data-list-id="${esc(l.id)}">
        <label class="sr-only" for="quick-add-input">New card in ${esc(l.name)}</label>
        <textarea id="quick-add-input" placeholder="Write a card…  !1 high · #today due" required></textarea>
        <div class="quick-add-foot">
          <span class="quick-add-hint">Enter adds · Shift Enter for a new line</span>
          <div class="quick-add-actions">
            <button class="btn btn-primary btn-sm" type="submit">Add</button>
            <button class="btn-text" type="button" data-quick-cancel>Cancel</button>
          </div>
        </div>
      </form>`;
  }

  function columnHTML(l, index) {
    const manage = isBoardOwner();
    const editable = canEditCards();
    const cards = displayedCards(l);
    const total = l.cards.length;
    const done = l.cards.filter((c) => c.done).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const totalOpen = l.cards.filter((c) => !c.done).length;
    const emptyMessage = state.query.trim()
      ? `No cards match “${esc(state.query.trim())}”`
      : state.filter === "done"
        ? "Nothing done here yet."
        : state.filter === "open"
          ? "No open cards. Nice."
          : "No cards yet. Add the first one below.";

    const menu = !manage
      ? ""
      : `<details class="menu column-menu">
          <summary aria-label="Actions for ${esc(l.name)}">${icons.dots}</summary>
          <div class="menu-panel">
            <button type="button" data-list-action="rename" data-list-id="${esc(l.id)}">Rename list</button>
            <button type="button" data-list-action="share" data-list-id="${esc(l.id)}">Share this list</button>
            <button type="button" data-list-action="clear-done" data-list-id="${esc(l.id)}">Clear done cards</button>
            <div class="sep"></div>
            <button type="button" class="danger" data-list-action="delete" data-list-id="${esc(l.id)}">Delete list</button>
          </div>
        </details>`;

    return `
      <section class="column" data-list-id="${esc(l.id)}" aria-label="${esc(l.name)} list">
        <header class="column-head">
          <span class="column-index">${String(index + 1).padStart(2, "0")}</span>
          <h2>${esc(l.name)}</h2>
          <span class="column-count" title="${totalOpen} open of ${total}">${cards.length}</span>
          ${menu}
        </header>
        <div class="column-progress" title="${done} of ${total} done"><i style="width:${pct}%"></i></div>
        <div class="cards" data-cards-for="${esc(l.id)}">
          ${cards.map((c) => cardHTML(c, l)).join("")}
          ${!cards.length ? `<div class="column-empty">${emptyMessage}</div>` : ""}
        </div>
        ${
          !editable
            ? ""
            : state.quickAddListId === l.id
              ? quickAddHTML(l)
              : state.filter === "done"
                ? ""
                : `<button class="quick-add-btn" type="button" data-add-card="${esc(l.id)}">${icons.plus}Add a card</button>`
        }
      </section>`;
  }

  function newListHTML() {
    if (state.newListOpen) {
      return `
        <div class="column-new" data-new-list>
          <form class="new-list-form" id="new-list-form">
            <label class="sr-only" for="new-list-input">List name</label>
            <input id="new-list-input" maxlength="60" placeholder="List name" required />
            <div class="form-actions">
              <button class="btn btn-primary btn-sm" type="submit">Add list</button>
              <button class="btn-text" type="button" data-cancel-list>Cancel</button>
            </div>
          </form>
        </div>`;
    }
    return `
      <div class="column-new" data-new-list>
        <button class="column-new-btn" type="button" data-new-list-btn>${icons.plus}Add another list</button>
      </div>`;
  }

  function renderBoard() {
    const b = board();
    const root = $("#board");
    if (!b) {
      root.innerHTML = `<div class="no-board"><h2>No boards yet</h2><p>Create a board from the sidebar to start.</p></div>`;
      return;
    }
    const lists = visibleLists(b);
    root.innerHTML =
      lists.map((l, i) => columnHTML(l, i)).join("") + (isBoardOwner(b) ? newListHTML() : "");

    const hint = $("#board-hint");
    if (hint) {
      const query = state.query.trim();
      const parts = [];
      if (isGuest(b)) parts.push("Guest access to one column");
      if (query) {
        const n = lists.reduce((sum, l) => sum + displayedCards(l).length, 0);
        parts.push(`${n} ${n === 1 ? "match" : "matches"} for “${query}”`);
      } else if (state.sort !== "manual") {
        parts.push("Switch to Manual sort to drag cards");
      } else {
        parts.push("Drag cards between lists");
      }
      parts.push(state.theme === "dark" ? "Ctrl K for commands" : "Ctrl K for commands");
      hint.innerHTML = `${parts.map(esc).join(" · ")} <kbd>Ctrl K</kbd>`;
    }

    requestAnimationFrame(() => {
      const quick = $("#quick-add-input");
      if (quick && state.focusQuickAdd) {
        growTextarea(quick);
        quick.focus();
        quick.setSelectionRange(quick.value.length, quick.value.length);
        state.focusQuickAdd = false;
      }
      const newList = $("#new-list-input");
      if (newList && state.focusNewList) {
        newList.focus();
        state.focusNewList = false;
      }
      if (state.scrollToListId) {
        const cards = $(`[data-cards-for="${state.scrollToListId}"]`);
        if (cards) cards.scrollTop = cards.scrollHeight;
        state.scrollToListId = null;
      }
    });
  }

  function growTextarea(el, min = 72) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, min)}px`;
  }

  function applyTheme() {
    document.documentElement.classList.toggle("light", state.theme === "light");
    const btn = $("#theme-toggle");
    if (!btn) return;
    if (state.theme === "light") {
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/></svg>';
      btn.setAttribute("aria-label", "Switch to dark mode");
      btn.title = "Switch to dark mode";
    } else {
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
      btn.setAttribute("aria-label", "Switch to light mode");
      btn.title = "Switch to light mode";
    }
  }

  function toggleTheme() {
    state.theme = state.theme === "light" ? "dark" : "light";
    localStorage.setItem("theme", state.theme);
    applyTheme();
    renderBoard();
  }

  function toast(message, actionLabel = "", action = null) {
    const el = $("#toast");
    $("#toast-text").textContent = message;
    const btn = $("#toast-action");
    clearTimeout(state.toastTimer);
    state.toastAction = action;
    if (actionLabel && action) {
      btn.textContent = actionLabel;
      btn.classList.remove("hidden");
    } else {
      btn.classList.add("hidden");
      btn.textContent = "";
    }
    el.classList.remove("error");
    el.classList.add("show");
    state.toastTimer = setTimeout(hideToast, action ? 5600 : 3400);
  }

  function hideToast() {
    $("#toast").classList.remove("show");
    clearTimeout(state.toastTimer);
    state.toastAction = null;
  }

  function closeSidebar() {
    $("#sidebar").classList.remove("open");
    $("#sidebar-backdrop").classList.remove("show");
  }

  function openSidebar() {
    $("#sidebar").classList.add("open");
    $("#sidebar-backdrop").classList.add("show");
  }

  function trapFocus(e, container) {
    if (e.key !== "Tab" || !container) return;
    const focusables = $$(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      container
    ).filter((el) => el.offsetParent !== null && el.getClientRects().length);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function openDrawerShell() {
    $("#card-drawer").classList.add("open");
    $("#card-drawer").setAttribute("aria-hidden", "false");
    $("#drawer-overlay").classList.add("open");
  }

  function closeDrawer(restore = true) {
    const hadCard = !!state.openCardId;
    $("#card-drawer").classList.remove("open");
    $("#card-drawer").setAttribute("aria-hidden", "true");
    $("#drawer-overlay").classList.remove("open");
    state.openCardId = null;
    if (hadCard) renderBehind();
    if (restore && state.lastFocus && document.contains(state.lastFocus)) {
      state.lastFocus.focus({ preventScroll: true });
    }
    state.lastFocus = null;
  }

  function openCard(cardId) {
    const found = findCard(cardId);
    if (!found) return;
    state.lastFocus = document.activeElement;
    state.openCardId = cardId;
    renderDrawer();
    openDrawerShell();
    requestAnimationFrame(() => {
      const title = $("#card-title-input");
      if (title) {
        growTextarea(title, 40);
        title.focus();
        title.setSelectionRange(title.value.length, title.value.length);
      }
    });
  }

  function renderDrawer(preserveScroll = false) {
    const found = state.openCardId ? findCard(state.openCardId) : null;
    if (!found) {
      if ($("#card-drawer").classList.contains("open")) closeDrawer(false);
      return;
    }
    const { card: c, list: l } = found;
    const b = board();
    const editable = canEditCards(b);
    const due = c.due || "";
    const lists = visibleLists(b);
    const repeatOptions = ["", "daily", "weekly", "monthly", "yearly"];
    if (c.repeat && !repeatOptions.includes(c.repeat)) repeatOptions.push(c.repeat);
    const subtaskDone = c.subtasks.filter((s) => s.done).length;
    const pct = c.subtasks.length ? Math.round((subtaskDone / c.subtasks.length) * 100) : 0;
    const scrollEl = $(".drawer-scroll");
    const scrollTop = preserveScroll && scrollEl ? scrollEl.scrollTop : 0;

    $("#drawer-content").innerHTML = `
      <div class="drawer-scroll">
        <div class="drawer-top">
          <span class="drawer-kicker">Card in <strong>${esc(l.name)}</strong></span>
          <button class="icon-btn" type="button" data-close-drawer aria-label="Close card">${icons.close}</button>
        </div>
        <textarea class="drawer-title" id="card-title-input" rows="1" data-card-field="title" aria-label="Card title" ${editable ? "" : "readonly"}>${esc(c.title)}</textarea>
        <div class="drawer-status">
          <label class="check-toggle">
            <input type="checkbox" id="drawer-done" data-card-done ${c.done ? "checked" : ""} ${editable ? "" : "disabled"} />
            Mark complete
          </label>
          <span class="drawer-updated">${editable ? `Updated ${esc(timeAgo(c.updatedAt))}` : "View only"}</span>
        </div>

        <div class="field-grid">
          <div class="field-group full">
            <span class="field-label" id="priority-label">Priority</span>
            <div class="seg" role="group" aria-labelledby="priority-label">
              ${[
                [1, "High"],
                [2, "Medium"],
                [3, "Low"],
                [0, "None"],
              ]
                .map(
                  ([value, label]) =>
                    `<button type="button" data-card-priority="${value}" aria-pressed="${c.priority === value}" ${editable ? "" : "disabled"}>${label}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="field-group">
            <label class="field-label" for="drawer-due">Due date</label>
            <input class="field-control" id="drawer-due" type="date" value="${esc(due)}" data-card-field="due" ${editable ? "" : "disabled"} />
            ${
              editable
                ? `<div class="due-quick">
                     <button type="button" data-due-quick="0">Today</button>
                     <button type="button" data-due-quick="1">Tomorrow</button>
                     <button type="button" data-due-quick="clear">Clear date</button>
                   </div>`
                : ""
            }
          </div>
          <div class="field-group">
            <label class="field-label" for="drawer-repeat">Repeat</label>
            <select class="field-control" id="drawer-repeat" data-card-field="repeat" ${editable ? "" : "disabled"}>
              ${repeatOptions
                .map(
                  (value) =>
                    `<option value="${esc(value)}" ${c.repeat === value ? "selected" : ""}>${value ? esc(value[0].toUpperCase() + value.slice(1)) : "Never"}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="drawer-list">List</label>
            <select class="field-control" id="drawer-list" data-card-field="list" ${lists.length < 2 || !editable ? "disabled" : ""}>
              ${lists.map((item) => `<option value="${esc(item.id)}" ${item.id === l.id ? "selected" : ""}>${esc(item.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field-group move-quick-group">
            <span class="field-label">Move quickly</span>
            <span class="field-control" style="display:flex;align-items:center;color:var(--faint);font-size:.7rem">${editable ? "Ctrl ← / →" : "View only"}</span>
          </div>
        </div>

        <div class="drawer-section">
          <div class="drawer-section-head">
            <h3 id="subtask-label">Subtasks</h3>
            <span class="subtask-count" id="subtask-count">${subtaskDone}/${c.subtasks.length}</span>
          </div>
          <div class="subtask-meter" aria-hidden="true"><i id="subtask-meter" style="width:${pct}%"></i></div>
          <ul class="subtask-list" aria-labelledby="subtask-label">
            ${
              c.subtasks.length
                ? c.subtasks
                    .map(
                      (s) => `
                <li class="subtask-row ${s.done ? "is-done" : ""}" data-subtask-row="${esc(s.id)}">
                  <label class="check-toggle">
                    <input type="checkbox" data-subtask-toggle="${esc(s.id)}" ${s.done ? "checked" : ""} aria-label="${esc(s.title)}" ${editable ? "" : "disabled"} />
                    <span>${esc(s.title)}</span>
                  </label>
                  ${editable ? `<button class="subtask-del" type="button" data-subtask-delete="${esc(s.id)}" aria-label="Delete subtask ${esc(s.title)}">${icons.close}</button>` : ""}
                </li>`
                    )
                    .join("")
                : `<li class="subtask-empty">${editable ? "Break this card into small, checkable pieces." : "No subtasks."}</li>`
            }
          </ul>
          ${
            editable
              ? `<form class="subtask-form" id="subtask-form">
                   <label class="sr-only" for="new-subtask">New subtask</label>
                   <input class="field-control" id="new-subtask" maxlength="120" placeholder="Add a subtask" required />
                   <button class="btn btn-line btn-sm" type="submit">Add</button>
                 </form>`
              : ""
          }
        </div>

        <div class="drawer-section">
          <div class="drawer-section-head"><h3><label for="drawer-notes">Notes</label></h3></div>
          <textarea class="field-control" id="drawer-notes" data-card-field="notes" placeholder="${editable ? "Add the context someone needs later…" : "No notes."}" ${editable ? "" : "readonly"}>${esc(c.notes)}</textarea>
        </div>

        <div class="drawer-foot">
          ${
            editable
              ? `<button class="btn-text danger-text" type="button" data-delete-card>${icons.trash} Move to trash</button>
                 <span class="btn-text">Changes save automatically</span>`
              : `<span class="btn-text">${icons.lock} View only — ask the board owner for edit access</span>`
          }
        </div>
      </div>`;

    if (preserveScroll && scrollEl) requestAnimationFrame(() => (scrollEl.scrollTop = scrollTop));
  }

  function updateSubtaskUI(c) {
    const done = c.subtasks.filter((s) => s.done).length;
    const total = c.subtasks.length;
    const count = $("#subtask-count");
    const meter = $("#subtask-meter");
    if (count) count.textContent = `${done}/${total}`;
    if (meter) meter.style.width = total ? `${Math.round((done / total) * 100)}%` : "0%";
  }

  function setCardPriority(value) {
    const found = findCard(state.openCardId);
    if (!found) return;
    if (!canEditCards()) {
      toast("View only — ask the board owner for edit access");
      return;
    }
    found.card.priority = Number(value) || 0;
    touch(found.card);
    save();
    $$("[data-card-priority]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.cardPriority) === found.card.priority));
    });
    renderBehind();
  }

  function setCardDone(done, viaDrawer = false, cardId = state.openCardId) {
    const found = findCard(cardId);
    if (!found) return;
    if (!canEditCards()) {
      toast("View only — ask the board owner for edit access");
      return;
    }
    found.card.done = done;
    touch(found.card);
    if (done) {
      state.justDoneId = found.card.id;
      log("completed", found.card.title);
      setTimeout(() => {
        state.justDoneId = null;
        const el = $(`[data-card-id="${found.card.id}"]`);
        if (el) el.classList.remove("just-done");
      }, 420);
    } else {
      log("reopened", found.card.title);
    }
    save();
    renderBehind();
    if (viaDrawer) renderDrawer(true);
    if (done) toast(`“${found.card.title}” marked complete`, "Undo", () => {
      const current = findCard(found.card.id);
      if (!current) return;
      current.card.done = false;
      touch(current.card);
      save();
      renderBehind();
      renderDrawer(true);
    });
  }

  function moveCardTo(cardId, targetListId, index = null, quiet = false) {
    if (!canEditCards()) return false;
    const found = findCard(cardId);
    if (!found) return false;
    const target = visibleLists().find((l) => l.id === targetListId);
    if (!target) return false;
    if (found.list.id === targetListId && index === null) return false;
    const [card] = found.list.cards.splice(found.index, 1);
    const insertAt = index === null ? target.cards.length : Math.max(0, Math.min(index, target.cards.length));
    target.cards.splice(insertAt, 0, card);
    touch(card);
    if (!quiet && found.list.id !== targetListId) log("moved", `“${card.title}” to ${target.name}`);
    save();
    renderBehind();
    if (state.openCardId === cardId) renderDrawer(true);
    return true;
  }

  function deleteCard(cardId) {
    if (!canEditCards()) {
      toast("View only — ask the board owner for edit access");
      return;
    }
    const found = findCard(cardId);
    if (!found) return;
    const b = board();
    const [card] = found.list.cards.splice(found.index, 1);
    const trash = {
      id: uid("tr"),
      type: "card",
      name: card.title,
      card,
      listId: found.list.id,
      index: found.index,
      at: new Date().toISOString(),
    };
    b.trashed = b.trashed || [];
    b.trashed.unshift(trash);
    log("moved to trash", card.title);
    save();
    if (state.openCardId === cardId) closeDrawer(false);
    renderBehind();
    toast(`“${card.title}” moved to trash`, "Undo", () => restoreTrash(trash.id));
  }

  function restoreTrash(trashId) {
    const b = board();
    const index = (b.trashed || []).findIndex((t) => t.id === trashId);
    if (index === -1) return;
    const [item] = b.trashed.splice(index, 1);
    if (item.type === "card") {
      const target = b.lists.find((l) => l.id === item.listId) || visibleLists(b)[0];
      if (!target) return;
      target.cards.splice(Math.min(item.index ?? target.cards.length, target.cards.length), 0, item.card);
    } else if (item.type === "list") {
      b.lists.splice(Math.min(item.index ?? b.lists.length, b.lists.length), 0, item.list);
    }
    save();
    renderBehind();
    toast(`“${item.name}” restored`);
  }

  function openModal(title, bodyHTML) {
    state.modalReturnFocus = document.activeElement;
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHTML;
    $("#modal").classList.add("open");
    $("#modal").setAttribute("aria-hidden", "false");
    $("#modal-overlay").classList.add("open");
    requestAnimationFrame(() => {
      const first = $("#modal-body input, #modal-body select, #modal-body textarea, #modal-body button, #modal-close");
      if (first) first.focus({ preventScroll: true });
    });
  }

  function closeModal(restore = true) {
    $("#modal").classList.remove("open");
    $("#modal").setAttribute("aria-hidden", "true");
    $("#modal-overlay").classList.remove("open");
    if (restore && state.modalReturnFocus && document.contains(state.modalReturnFocus)) {
      state.modalReturnFocus.focus({ preventScroll: true });
    }
    state.modalReturnFocus = null;
  }

  function confirmModal(title, message, confirmLabel, onConfirm) {
    openModal(
      title,
      `<p class="modal-lead">${esc(message)}</p>
       <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
         <button class="btn btn-line" type="button" data-modal-cancel>Cancel</button>
         <button class="btn btn-danger" type="button" data-modal-confirm>${esc(confirmLabel)}</button>
       </div>`
    );
    $("[data-modal-confirm]").addEventListener("click", () => {
      closeModal(false);
      onConfirm();
    });
    $("[data-modal-cancel]").addEventListener("click", () => closeModal());
  }

  function openCardModal(cardId) {
    openCard(cardId);
  }

  function ownerName(b = board()) {
    return b?.members?.find((m) => m.role === "owner")?.name || "the owner";
  }

  function shareUrl(list) {
    const origin = location.origin && location.origin !== "null" ? location.origin : "https://astute-to-do-list-app.vercel.app";
    return `${origin}/join/${encodeURIComponent(list.id)}`;
  }

  async function copyText(text, label = "Link copied") {
    try {
      await navigator.clipboard.writeText(text);
      toast(label);
    } catch (err) {
      const temp = document.createElement("textarea");
      temp.value = text;
      temp.style.position = "fixed";
      temp.style.opacity = "0";
      document.body.appendChild(temp);
      temp.select();
      try {
        document.execCommand("copy");
        toast(label);
      } catch (err2) {
        toast("Copy failed — select the link manually", "", null);
      }
      temp.remove();
    }
  }

  function nameFromEmail(email) {
    return email
      .split("@")[0]
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(" ") || "New member";
  }

  function openShareModal() {
    const b = board();
    if (isGuest(b)) {
      openGuestAccessModal();
      return;
    }
    const manage = isBoardOwner(b);
    const members = b.members || [];
    const memberRows = members
      .map((m) => {
        const roleControl =
          m.role === "owner"
            ? '<span class="role-tag owner">Owner</span>'
            : manage
              ? `<select class="role-select" data-member-role="${esc(m.id)}" aria-label="Role for ${esc(m.name)}">
                   <option value="editor" ${m.role === "editor" ? "selected" : ""}>Editor</option>
                   <option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Viewer</option>
                 </select>`
              : `<span class="role-tag">${esc(m.role)}</span>`;
        const remove =
          manage && m.role !== "owner"
            ? `<button class="icon-plain" type="button" data-remove-member="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">${icons.close}</button>`
            : "";
        return `
          <div class="member-row">
            ${avatarHTML(m)}
            <div class="member-id"><strong>${esc(m.name)}${m.id === people.jd.id ? " (you)" : ""}</strong><span>${esc(m.email)}</span></div>
            ${roleControl}${remove}
          </div>`;
      })
      .join("");

    const listRows = b.lists
      .map((l) => {
        const n = l.shares?.length || 0;
        const action = manage
          ? `<button class="btn-text" type="button" data-share-list="${esc(l.id)}">${n ? "Manage" : "Share"}</button>`
          : n
            ? `<button class="btn-text" type="button" data-share-list="${esc(l.id)}">View</button>`
            : "";
        return `
          <div class="list-share-row">
            <span class="list-share-name">${esc(l.name)}</span>
            <span class="list-share-meta">${n ? plural(n, "guest", "guests") : "Not shared"}</span>
            ${action}
          </div>`;
      })
      .join("");

    openModal(
      "People & sharing",
      `<p class="modal-lead">Everyone on this board sees every list. Share a single list when someone only needs one column — they never see the rest of the board.</p>
       <h3 class="modal-subhead">Board members</h3>
       <div class="member-list">${memberRows}</div>
       ${
         manage
           ? `<form class="invite-form" id="invite-board-form">
                <label class="sr-only" for="invite-email">Email address</label>
                <input class="field-control" id="invite-email" type="email" placeholder="name@company.com" required />
                <select class="field-control" id="invite-role" aria-label="Role">
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button class="btn btn-primary" type="submit">Invite</button>
              </form>`
           : `<p class="modal-note">You are an ${esc((memberOf(b, people.jd.id)?.role || "editor").toLowerCase())} on this board. Only ${esc(ownerName(b))} can change board access.</p>`
       }
       <h3 class="modal-subhead">List-only guests</h3>
       <p class="modal-note">One column, no board settings, no other lists.</p>
       <div class="list-share-grid">${listRows}</div>`
    );
  }

  function openGuestAccessModal() {
    const b = board();
    const list = b.lists.find((l) => l.id === b.access.listId);
    openModal(
      "List access",
      `<div class="empty-state" style="padding:22px 14px;text-align:left">
         <span class="guest-pill" style="display:inline-block;margin-bottom:10px">Guest</span>
         <strong>${esc(list?.name || "One list")} · ${esc(b.name)}</strong>
         <p class="modal-lead" style="margin-top:6px">You can open, edit and complete cards in this column. The other lists and the board settings stay private.</p>
       </div>
       <h3 class="modal-subhead">Shared by</h3>
       <div class="member-row">
         ${avatarHTML(b.members.find((m) => m.role === "owner") || b.members[0])}
         <div class="member-id"><strong>${esc(ownerName(b))}</strong><span>Board owner</span></div>
         <span class="role-tag">Owner</span>
       </div>
       <p class="modal-note">Need the whole board? Ask ${esc(ownerName(b))} for a board invite.</p>
       <div style="display:flex;justify-content:flex-end;margin-top:16px">
         <button class="btn btn-primary" type="button" data-request-access>Request board access</button>
       </div>`
    );
  }

  function openListShareModal(listId) {
    const b = board();
    const l = visibleLists(b).find((item) => item.id === listId);
    if (!l) return;
    const manage = isBoardOwner(b);
    const guests = l.shares || [];
    const rows = guests.length
      ? guests
          .map(
            (g) => `
          <div class="member-row">
            ${avatarHTML({ ...g, role: g.role })}
            <div class="member-id"><strong>${esc(g.name)}</strong><span>${esc(g.email)}</span></div>
            ${
              manage
                ? `<select class="role-select" data-list-guest-role="${esc(g.id)}" aria-label="Role for ${esc(g.name)}">
                     <option value="viewer" ${g.role === "viewer" ? "selected" : ""}>Viewer</option>
                     <option value="editor" ${g.role === "editor" ? "selected" : ""}>Editor</option>
                   </select>
                   <button class="icon-plain" type="button" data-remove-list-guest="${esc(g.id)}" aria-label="Remove ${esc(g.name)}">${icons.close}</button>`
                : `<span class="role-tag">${esc(g.role)}</span>`
            }
          </div>`
          )
          .join("")
      : '<div class="empty-state" style="padding:20px 12px">No guests on this list yet.</div>';

    const link = shareUrl(l);
    openModal(
      `Share “${l.name}”`,
      `<p class="modal-lead">A guest gets this column and nothing else. They can ${guests.some((g) => g.role === "editor") ? "edit cards" : "read and edit cards"}, but never see the board’s other lists or people.</p>
       ${
         manage
           ? `<h3 class="modal-subhead">Guest link</h3>
              <div class="share-link-row">
                <input class="field-control" id="list-share-link" value="${esc(link)}" readonly aria-label="Guest link" />
                <button class="btn btn-line" type="button" data-copy-link="${esc(link)}">Copy</button>
              </div>
              <p class="modal-note">Anyone with the link joins this one column. You can remove them below.</p>`
           : `<p class="modal-note">Only ${esc(ownerName(b))} can invite or remove guests.</p>`
       }
       <h3 class="modal-subhead">People with list access</h3>
       <div class="member-list">${rows}</div>
       ${
         manage
           ? `<form class="invite-form" id="list-share-form" data-list-id="${esc(l.id)}" style="flex-wrap:wrap">
                <label class="sr-only" for="list-guest-name">Name</label>
                <input class="field-control" id="list-guest-name" placeholder="Name" required style="flex:1 1 110px" />
                <label class="sr-only" for="list-guest-email">Email</label>
                <input class="field-control" id="list-guest-email" type="email" placeholder="Email" required style="flex:1 1 140px" />
                <select class="field-control" id="list-guest-role" aria-label="Guest role" style="flex:0 0 90px">
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                </select>
                <button class="btn btn-primary" type="submit">Invite</button>
              </form>`
           : ""
       }`
    );
  }

  function openActivityModal() {
    const b = board();
    const items = b.activity || [];
    openModal(
      "Board activity",
      `<p class="modal-lead">Everything that moved on ${esc(b.name)}, newest first.</p>
       ${
         items.length
           ? `<div class="activity-feed">${items
               .map(
                 (a) => `
             <div class="activity-row">
               <span class="activity-dot" aria-hidden="true"></span>
               <div class="activity-body"><strong>${esc(a.who)}</strong> ${esc(a.action)} <em>${esc(a.target)}</em><span class="activity-when">${esc(timeAgo(a.at))}</span></div>
             </div>`
               )
               .join("")}</div>`
           : '<div class="empty-state" style="margin-top:14px"><strong>Nothing yet</strong>Move a card and it will show up here.</div>'
       }`
    );
  }

  function openTrashModal() {
    const b = board();
    if (!isBoardOwner(b)) {
      toast("Only the board owner can open the trash");
      return;
    }
    const items = b.trashed || [];
    const archived = state.archivedBoards || [];
    const rows = items
      .map(
        (item) => `
        <div class="trash-row">
          <div class="trash-id"><strong>${esc(item.name)}</strong><span>${item.type === "list" ? `List · ${plural(item.list.cards.length, "card", "cards")}` : "Card"} · ${esc(timeAgo(item.at))}</span></div>
          <button class="btn-text" type="button" data-restore-trash="${esc(item.id)}">Restore</button>
        </div>`
      )
      .join("");
    const archivedRows = archived
      .map(
        (entry) => `
        <div class="trash-row">
          <div class="trash-id"><strong>${esc(entry.board.name)}</strong><span>Archived board · ${esc(timeAgo(entry.at))}</span></div>
          <button class="btn-text" type="button" data-restore-board="${esc(entry.id)}">Restore</button>
        </div>`
      )
      .join("");
    openModal(
      "Trash & archive",
      `${
        items.length || archived.length
          ? `${items.length ? `<h3 class="modal-subhead" style="margin-top:0">Recently deleted</h3>${rows}` : ""}
             ${archived.length ? `<h3 class="modal-subhead">Archived boards</h3>${archivedRows}` : ""}`
          : '<div class="empty-state"><strong>Nothing in the bin</strong>Deleted cards and lists wait here before they are gone for good.</div>'
      }
       ${
         items.length
           ? `<div class="trash-foot"><button class="btn-text danger-text" type="button" data-empty-trash>Empty trash</button></div>`
           : ""
       }`
    );
  }

  function restoreArchivedBoard(entryId, activate = true) {
    const index = (state.archivedBoards || []).findIndex((entry) => entry.id === entryId);
    if (index === -1) return;
    const [entry] = state.archivedBoards.splice(index, 1);
    state.boards.push(entry.board);
    if (activate) state.activeBoardId = entry.board.id;
    save();
    closeModal(false);
    render();
    toast(`“${entry.board.name}” restored`);
  }

  function archiveBoard() {
    const b = board();
    if (!b || !isBoardOwner(b)) {
      toast("Only the board owner can archive it");
      return;
    }
    confirmModal("Archive this board?", `“${b.name}” and its lists leave the sidebar. You can restore it from Trash & archive.`, "Archive board", () => {
      const index = state.boards.findIndex((item) => item.id === b.id);
      if (index === -1) return;
      state.boards.splice(index, 1);
      const entry = { id: uid("arc"), board: b, at: new Date().toISOString() };
      state.archivedBoards = state.archivedBoards || [];
      state.archivedBoards.unshift(entry);
      if (state.activeBoardId === b.id) state.activeBoardId = state.boards[0]?.id || "";
      save();
      render();
      toast(`“${b.name}” archived`, "Undo", () => restoreArchivedBoard(entry.id));
    });
  }

  function openSecurityModal() {
    openModal(
      "Account & security",
      `<div class="account-grid">
         <div class="account-cell"><span>Signed in as</span><strong>Judge Demo</strong></div>
         <div class="account-cell"><span>Email</span><strong>judge@todoapp.demo</strong></div>
         <div class="account-cell"><span>Session</span><strong>This device · active now</strong></div>
         <div class="account-cell"><span>Workspace</span><strong>${plural(state.boards.length, "board", "boards")} · ${plural(sharedBoards().length, "shared", "shared")}</strong></div>
       </div>
       <h3 class="modal-subhead">How access is protected</h3>
       <ul class="security-list">
         <li>CSRF-protected forms and HttpOnly session cookies</li>
         <li>Login throttled after repeated failed attempts</li>
         <li>Every board and list checked against the signed-in account</li>
         <li>Guest links scoped to a single list</li>
       </ul>
       <h3 class="modal-subhead">Prototype data</h3>
       <p class="modal-note">Everything here is stored in this browser only. Reset it to return to the seeded demo.</p>
       <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
         <button class="btn btn-line" type="button" data-export-all>${icons.download}Export everything</button>
         <button class="btn btn-line" type="button" data-reset-demo>Reset demo data</button>
         <button class="btn-text" type="button" data-sign-out>Sign out</button>
       </div>`
    );
  }

  function openShortcutsModal() {
    const rows = [
      ["Command palette", "Ctrl K"],
      ["Close the top layer", "Esc"],
      ["Focus board search", "/"],
      ["Open this shortcuts sheet", "?"],
      ["Quick add to the first list", "N"],
      ["Move a focused card between lists", "Ctrl ← / →"],
      ["Open a focused card", "Enter"],
      ["Reorder or move cards", "Drag"],
    ];
    openModal(
      "Keyboard shortcuts",
      `<p class="modal-lead">The board is usable without a pointer. Every overlay traps focus and returns it when closed.</p>
       <div class="shortcut-list" style="margin-top:16px">
         ${rows.map(([label, key]) => `<span>${esc(label)}</span><kbd>${esc(key)}</kbd>`).join("")}
       </div>`
    );
  }

  function openRenameBoardModal() {
    const b = board();
    if (!isBoardOwner(b)) {
      toast("Only the board owner can rename it");
      return;
    }
    openModal(
      "Rename board",
      `<form id="rename-board-form">
         <label class="field-label" for="rename-board-input">Board name</label>
         <input class="field-control" id="rename-board-input" maxlength="60" value="${esc(b.name)}" required style="margin-top:5px" />
         <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
           <button class="btn btn-line" type="button" data-modal-cancel>Cancel</button>
           <button class="btn btn-primary" type="submit">Save name</button>
         </div>
       </form>`
    );
  }

  function openRenameListModal(listId) {
    const b = board();
    if (!isBoardOwner(b)) {
      toast("Only the board owner can rename lists");
      return;
    }
    const l = b.lists.find((item) => item.id === listId);
    if (!l) return;
    openModal(
      "Rename list",
      `<form id="rename-list-form" data-list-id="${esc(l.id)}">
         <label class="field-label" for="rename-list-input">List name</label>
         <input class="field-control" id="rename-list-input" maxlength="60" value="${esc(l.name)}" required style="margin-top:5px" />
         <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
           <button class="btn btn-line" type="button" data-modal-cancel>Cancel</button>
           <button class="btn btn-primary" type="submit">Save name</button>
         </div>
       </form>`
    );
  }

  function closeMenus() {
    $$("details.menu[open]").forEach((details) => (details.open = false));
  }

  function openQuickAdd(listId) {
    if (!canEditCards()) {
      toast("View only — ask the board owner for edit access");
      return;
    }
    const list = visibleLists().find((l) => l.id === listId);
    if (!list) return;
    closeMenus();
    state.quickAddListId = listId;
    state.focusQuickAdd = true;
    renderBoard();
    requestAnimationFrame(() => {
      const column = $(`.column[data-list-id="${listId}"]`);
      if (column) column.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function parseQuickAdd(raw) {
    let priority = 0;
    let due = null;
    let text = String(raw);
    text = text.replace(/!(1|2|3)\b/g, (match, p) => {
      priority = Number(p);
      return " ";
    });
    text = text.replace(/#(today|tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{4}-\d{2}-\d{2})\b/gi, (match, token) => {
      const value = token.toLowerCase();
      if (value === "today") due = isoDay(0);
      else if (value === "tomorrow") due = isoDay(1);
      else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) due = value;
      else {
        const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
        const target = names.indexOf(value.slice(0, 3));
        if (target !== -1) {
          const diff = (target - today().getDay() + 7) % 7;
          due = isoDay(diff);
        }
      }
      return " ";
    });
    return {
      title: text.replace(/\s{2,}/g, " ").replace(/^[\s·,;:\-–—]+|[\s·,;:\-–—]+$/g, "").trim(),
      priority,
      due,
    };
  }

  function addCardToList(listId, title, opts = {}) {
    if (!canEditCards()) return null;
    const l = board()?.lists.find((item) => item.id === listId);
    if (!l) return null;
    const c = card(uid("c"), title.slice(0, 240), { ...opts, created: 0, updated: 0 });
    l.cards.push(c);
    log("added", c.title);
    state.scrollToListId = listId;
    save();
    render();
    toast("Card added", "Undo", () => {
      const current = board()?.lists.find((item) => item.id === listId);
      if (!current) return;
      current.cards = current.cards.filter((item) => item.id !== c.id);
      save();
      render();
    });
    return c;
  }

  function createList(name) {
    const b = board();
    if (!b || !isBoardOwner(b)) return;
    const l = { id: uid("l"), name: name.trim(), cards: [], shares: [] };
    b.lists.push(l);
    log("added a list", l.name);
    state.newListOpen = false;
    save();
    render();
    toast(`“${l.name}” added`, "Undo", () => {
      const current = board();
      current.lists = current.lists.filter((item) => item.id !== l.id);
      save();
      render();
    });
  }

  function createBoard(name) {
    const b = {
      id: uid("b"),
      name: name.trim(),
      ownerId: people.jd.id,
      members: [member(people.jd, "owner")],
      createdAt: new Date().toISOString(),
      access: null,
      lists: ["To do", "Doing", "Done"].map((listName) => ({ id: uid("l"), name: listName, cards: [], shares: [] })),
      activity: [{ id: uid("act"), who: "Judge Demo", action: "created", target: name.trim(), at: new Date().toISOString() }],
      trashed: [],
    };
    state.boards.push(b);
    switchBoard(b.id);
    toast(`“${b.name}” created with To do, Doing and Done`);
  }

  function switchBoard(boardId) {
    if (!state.boards.some((b) => b.id === boardId)) return;
    state.activeBoardId = boardId;
    state.filter = "all";
    state.sort = "manual";
    state.query = "";
    state.quickAddListId = null;
    state.newListOpen = false;
    const search = $("#search-input");
    if (search) search.value = "";
    if ($("#modal").classList.contains("open")) closeModal(false);
    if ($("#palette").classList.contains("open")) closePalette(false);
    if ($("#card-drawer").classList.contains("open")) closeDrawer(false);
    closeSidebar();
    save();
    render();
    window.scrollTo(0, 0);
  }

  function clearDone(listId) {
    const b = board();
    if (!isBoardOwner(b)) {
      toast("Only the board owner can clear done cards");
      return;
    }
    const l = b?.lists.find((item) => item.id === listId);
    if (!l) return;
    const done = l.cards.filter((c) => c.done);
    if (!done.length) {
      toast("No done cards in this list");
      return;
    }
    const entries = done.map((c) => ({
      id: uid("tr"),
      type: "card",
      name: c.title,
      card: c,
      listId: l.id,
      index: l.cards.indexOf(c),
      at: new Date().toISOString(),
    }));
    l.cards = l.cards.filter((c) => !c.done);
    b.trashed = b.trashed || [];
    b.trashed.unshift(...entries);
    log("cleared", `${entries.length} done ${entries.length === 1 ? "card" : "cards"} from ${l.name}`);
    save();
    render();
    toast(`${entries.length} done ${entries.length === 1 ? "card" : "cards"} cleared`, "Undo", () => {
      const current = board();
      entries.forEach((entry) => {
        const idx = current.trashed.findIndex((item) => item.id === entry.id);
        if (idx !== -1) {
          const [item] = current.trashed.splice(idx, 1);
          l.cards.push(item.card);
        }
      });
      save();
      render();
      toast("Done cards restored");
    });
  }

  function deleteList(listId) {
    const b = board();
    if (!isBoardOwner(b)) {
      toast("Only the board owner can delete lists");
      return;
    }
    const index = b?.lists.findIndex((item) => item.id === listId) ?? -1;
    if (!b || index === -1) return;
    const l = b.lists[index];
    confirmModal(
      "Delete this list?",
      `“${l.name}” and its ${plural(l.cards.length, "card", "cards")} move to trash. You can restore the whole list from there.`,
      "Delete list",
      () => {
        b.lists.splice(index, 1);
        b.trashed = b.trashed || [];
        const entry = { id: uid("tr"), type: "list", name: l.name, list: l, index, at: new Date().toISOString() };
        b.trashed.unshift(entry);
        log("deleted the list", l.name);
        save();
        render();
        toast(`“${l.name}” moved to trash`, "Undo", () => restoreTrash(entry.id));
      }
    );
  }

  function downloadFile(filename, text) {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function exportData(currentOnly = false) {
    const payload = {
      app: "Astute",
      format: "astute-boards",
      exportedAt: new Date().toISOString(),
      boards: currentOnly && board() ? [board()] : state.boards,
      archivedBoards: currentOnly ? [] : state.archivedBoards,
    };
    const name = currentOnly && board() ? board().name.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "astute-boards";
    downloadFile(`${name || "board"}.json`, JSON.stringify(payload, null, 2));
    toast(currentOnly ? "Board exported" : `${plural(payload.boards.length, "board", "boards")} exported`);
  }

  function normalizeImportedBoard(raw) {
    if (!raw || typeof raw.name !== "string" || !Array.isArray(raw.lists)) return null;
    const b = {
      id: typeof raw.id === "string" && raw.id ? raw.id : uid("b"),
      name: raw.name.slice(0, 60),
      ownerId: raw.ownerId || people.jd.id,
      members: Array.isArray(raw.members) && raw.members.length ? raw.members : [member(people.jd, "owner")],
      createdAt: raw.createdAt || new Date().toISOString(),
      access: raw.access || null,
      lists: raw.lists.map((l) => ({
        id: l.id || uid("l"),
        name: String(l.name || "List").slice(0, 60),
        cards: Array.isArray(l.cards) ? l.cards : [],
        shares: Array.isArray(l.shares) ? l.shares : [],
      })),
      activity: Array.isArray(raw.activity) ? raw.activity : [],
      trashed: Array.isArray(raw.trashed) ? raw.trashed : [],
    };
    return b;
  }

  function importData() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        input.remove();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const incoming = Array.isArray(parsed) ? parsed : parsed.boards;
          if (!Array.isArray(incoming)) throw new Error("Missing boards");
          const boardsToAdd = incoming.map(normalizeImportedBoard).filter(Boolean);
          if (!boardsToAdd.length) throw new Error("No valid boards");
          let added = 0;
          boardsToAdd.forEach((b) => {
            const index = state.boards.findIndex((item) => item.id === b.id);
            if (index === -1) {
              state.boards.push(b);
              added += 1;
            } else {
              state.boards[index] = b;
            }
          });
          state.activeBoardId = boardsToAdd[0].id;
          save();
          render();
          toast(`Imported ${plural(boardsToAdd.length, "board", "boards")}${added !== boardsToAdd.length ? " (merged)" : ""}`);
        } catch (err) {
          toast("That file is not a valid Astute export", "", null);
          $("#toast").classList.add("error");
        } finally {
          input.remove();
        }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  function resetDemoData() {
    confirmModal(
      "Reset the demo?",
      "This discards your prototype changes and restores the seeded boards, cards and activity. Theme preference is kept.",
      "Reset everything",
      () => {
        state.boards = seedBoards();
        state.activeBoardId = "b-personal";
        state.archivedBoards = [];
        state.filter = "all";
        state.sort = "manual";
        state.query = "";
        state.quickAddListId = null;
        state.newListOpen = false;
        state.openCardId = null;
        $("#search-input").value = "";
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (err) {
          /* ignore */
        }
        closeModal(false);
        if ($("#card-drawer").classList.contains("open")) closeDrawer(false);
        save();
        render();
        toast("Demo data reset");
      }
    );
  }

  function commandList() {
    const b = board();
    if (!b) return [];
    const lists = visibleLists(b);
    const first = lists[0];
    const guest = isGuest(b);
    const commands = [];
    if (first) {
      commands.push({
        label: "Add a card",
        hint: `to ${first.name}`,
        icon: "plus",
        run: () => openQuickAdd(first.id),
      });
    }
    if (!guest) {
      commands.push({
        label: "Add a list",
        hint: "columns",
        icon: "plus",
        run: () => {
          state.newListOpen = true;
          state.quickAddListId = null;
          renderBoard();
        },
      });
      commands.push({
        label: "Create a board",
        hint: "new",
        icon: "plus",
        run: () => {
          $("#new-board-wrap").classList.remove("hidden");
          $("#new-board-input").focus();
        },
      });
    }
    commands.push({
      label: "Search this board",
      hint: "/",
      icon: "sort",
      run: () => $("#search-input").focus(),
    });
    commands.push({
      label: guest ? "List access" : "People & sharing",
      hint: "access",
      icon: "users",
      run: () => (guest ? openGuestAccessModal() : openShareModal()),
    });
    commands.push({ label: "Board activity", hint: "log", icon: "activity", run: openActivityModal });
    if (!guest) commands.push({ label: "Trash & archive", hint: "recover", icon: "trash", run: openTrashModal });
    commands.push({ label: "Export this board", hint: "JSON", icon: "download", run: () => exportData(true) });
    commands.push({
      label: `Sort by ${state.sort === "manual" ? "due date" : state.sort === "due" ? "priority" : "manual"}`,
      hint: "order",
      icon: "sort",
      run: () => cycleSort(),
    });
    commands.push({
      label: state.filter === "all" ? "Show open only" : state.filter === "open" ? "Show done only" : "Show everything",
      hint: "filter",
      icon: "check",
      run: () => {
        state.filter = state.filter === "all" ? "open" : state.filter === "open" ? "done" : "all";
        renderHeader();
        renderBoard();
      },
    });
    commands.push({
      label: state.theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
      hint: "theme",
      icon: "key",
      run: toggleTheme,
    });
    state.boards.forEach((item) => {
      if (item.id === b.id) return;
      commands.push({
        label: `Go to ${item.name}`,
        hint: item.ownerId === people.jd.id ? "board" : "shared",
        icon: "share",
        run: () => switchBoard(item.id),
      });
    });
    commands.push({ label: "Keyboard shortcuts", hint: "?", icon: "key", run: openShortcutsModal });
    commands.push({ label: "Reset demo data", hint: "seeded", icon: "trash", run: resetDemoData });
    return commands;
  }

  function renderPalette() {
    const input = $("#palette-input");
    const query = input.value.trim().toLowerCase();
    const all = commandList();
    state.paletteItems = query
      ? all.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(query))
      : all;
    state.paletteIndex = Math.min(state.paletteIndex, Math.max(0, state.paletteItems.length - 1));
    const results = $("#palette-results");
    if (!state.paletteItems.length) {
      results.innerHTML = '<div class="palette-empty">No command matches that.</div>';
      input.setAttribute("aria-activedescendant", "");
      return;
    }
    results.innerHTML = state.paletteItems
      .map(
        (c, index) => `
        <button class="palette-item ${index === state.paletteIndex ? "is-active" : ""}" type="button" role="option"
          id="palette-option-${index}" data-command-index="${index}" aria-selected="${index === state.paletteIndex}">
          <span class="palette-item-icon">${icons[c.icon] || icons.plus}</span>
          <span class="palette-item-label">${esc(c.label)}</span>
          <span class="palette-item-hint">${esc(c.hint || "")}</span>
        </button>`
      )
      .join("");
    input.setAttribute("aria-activedescendant", `palette-option-${state.paletteIndex}`);
    const active = results.querySelector(".is-active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  function openPalette() {
    if ($("#palette").classList.contains("open")) return;
    state.paletteReturnFocus = document.activeElement;
    state.paletteIndex = 0;
    $("#palette-input").value = "";
    renderPalette();
    $("#palette").classList.add("open");
    $("#palette").setAttribute("aria-hidden", "false");
    $("#palette-overlay").classList.add("open");
    requestAnimationFrame(() => $("#palette-input").focus());
  }

  function closePalette(restore = true) {
    $("#palette").classList.remove("open");
    $("#palette").setAttribute("aria-hidden", "true");
    $("#palette-overlay").classList.remove("open");
    if (restore && state.paletteReturnFocus && document.contains(state.paletteReturnFocus)) {
      state.paletteReturnFocus.focus({ preventScroll: true });
    }
    state.paletteReturnFocus = null;
  }

  function runCommand(index) {
    const command = state.paletteItems[index];
    if (!command) return;
    closePalette(false);
    setTimeout(() => command.run(), 0);
  }

  function cycleSort() {
    state.sort = state.sort === "manual" ? "due" : state.sort === "due" ? "priority" : "manual";
    renderHeader();
    renderBoard();
    if (state.sort !== "manual") toast(`Sorted by ${state.sort === "due" ? "due date" : "priority"} · switch to Manual to drag`);
  }

  function moveCardRelative(cardId, direction) {
    if (!canEditCards()) return;
    const found = findCard(cardId);
    if (!found) return;
    const lists = visibleLists();
    if (lists.length < 2) {
      toast("This is the only list on the board");
      return;
    }
    const index = lists.findIndex((l) => l.id === found.list.id);
    const target = lists[(index + direction + lists.length) % lists.length];
    const [cardItem] = found.list.cards.splice(found.index, 1);
    target.cards.push(cardItem);
    touch(cardItem);
    log("moved", `“${cardItem.title}” to ${target.name}`);
    save();
    renderBehind();
    if (state.openCardId === cardId) renderDrawer(true);
    toast(`Moved to “${target.name}”`);
  }

  function handleBoardAction(action) {
    if (!action) return;
    closeMenus();
    if (action === "rename") openRenameBoardModal();
    else if (action === "people") openShareModal();
    else if (action === "activity") openActivityModal();
    else if (action === "export") exportData(true);
    else if (action === "archive") archiveBoard();
  }

  function handleListAction(action, listId) {
    if (!action) return;
    closeMenus();
    if (action === "rename") openRenameListModal(listId);
    else if (action === "share") openListShareModal(listId);
    else if (action === "clear-done") clearDone(listId);
    else if (action === "delete") deleteList(listId);
  }

  function onDocumentClick(e) {
    const t = e.target;
    if (Date.now() < state.suppressClickUntil && t.closest(".card")) {
      e.preventDefault();
      return;
    }

    const command = t.closest("[data-command-index]");
    if (command) {
      runCommand(Number(command.dataset.commandIndex));
      return;
    }
    if (t.closest("#palette-overlay")) {
      closePalette();
      return;
    }
    if (t.closest("#modal-close") || t.closest("[data-modal-cancel]")) {
      closeModal();
      return;
    }
    if (t.closest("#modal-overlay")) {
      closeModal();
      return;
    }
    if (t.closest("[data-close-drawer]") || t.closest("#drawer-overlay")) {
      closeDrawer();
      return;
    }
    if (t.closest("#toast-action")) {
      const action = state.toastAction;
      hideToast();
      if (action) action();
      return;
    }
    if (t.closest("#theme-toggle")) {
      toggleTheme();
      return;
    }
    if (t.closest("#mobile-menu")) {
      openSidebar();
      return;
    }
    if (t.closest("#sidebar-backdrop")) {
      closeSidebar();
      return;
    }
    if (t.closest(".brand")) {
      e.preventDefault();
      closeSidebar();
      return;
    }

    const boardItem = t.closest("[data-board-id]");
    if (boardItem) {
      switchBoard(boardItem.dataset.boardId);
      return;
    }
    if (t.closest("#new-board-btn")) {
      const wrap = $("#new-board-wrap");
      wrap.classList.toggle("hidden");
      if (!wrap.classList.contains("hidden")) $("#new-board-input").focus();
      return;
    }
    if (t.closest("#cancel-board")) {
      $("#new-board-wrap").classList.add("hidden");
      $("#new-board-input").value = "";
      return;
    }

    const tool = t.closest("[data-tool]");
    if (tool) {
      const name = tool.dataset.tool;
      if (name === "trash") openTrashModal();
      else if (name === "export") exportData(false);
      else if (name === "import") importData();
      else if (name === "security") openSecurityModal();
      return;
    }
    if (t.closest("#top-user")) {
      openSecurityModal();
      return;
    }
    if (t.closest("#add-list-btn")) {
      if (isGuest()) {
        toast("Guests cannot add lists");
        return;
      }
      state.newListOpen = true;
      state.quickAddListId = null;
      state.focusNewList = true;
      renderBoard();
      requestAnimationFrame(() => $(`[data-new-list]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
      return;
    }
    if (t.closest("#share-board-btn")) {
      if (isGuest()) openGuestAccessModal();
      else openShareModal();
      return;
    }
    if (t.closest("#activity-btn")) {
      openActivityModal();
      return;
    }
    if (t.closest("#sort-btn")) {
      cycleSort();
      return;
    }
    const filterBtn = t.closest("[data-filter]");
    if (filterBtn) {
      state.filter = filterBtn.dataset.filter;
      state.quickAddListId = null;
      renderHeader();
      renderBoard();
      return;
    }

    const boardAction = t.closest("[data-board-action]");
    if (boardAction) {
      handleBoardAction(boardAction.dataset.boardAction);
      return;
    }

    const check = t.closest("[data-check-card]");
    if (check) {
      const isDone = check.getAttribute("aria-pressed") === "true";
      setCardDone(!isDone, false, check.dataset.checkCard);
      return;
    }
    const addCard = t.closest("[data-add-card]");
    if (addCard) {
      openQuickAdd(addCard.dataset.addCard);
      return;
    }
    if (t.closest("[data-quick-cancel]")) {
      state.quickAddListId = null;
      state.focusQuickAdd = false;
      renderBoard();
      return;
    }
    if (t.closest("[data-new-list-btn]")) {
      state.newListOpen = true;
      state.focusNewList = true;
      renderBoard();
      return;
    }
    if (t.closest("[data-cancel-list]")) {
      state.newListOpen = false;
      state.focusNewList = false;
      renderBoard();
      return;
    }
    const listAction = t.closest("[data-list-action]");
    if (listAction) {
      handleListAction(listAction.dataset.listAction, listAction.dataset.listId);
      return;
    }

    const priority = t.closest("[data-card-priority]");
    if (priority) {
      setCardPriority(priority.dataset.cardPriority);
      return;
    }
    const dueQuick = t.closest("[data-due-quick]");
    if (dueQuick) {
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      const value = dueQuick.dataset.dueQuick;
      found.card.due = value === "clear" ? null : isoDay(Number(value));
      touch(found.card);
      const input = $("#drawer-due");
      if (input) input.value = found.card.due || "";
      save();
      renderBehind();
      return;
    }
    if (t.closest("[data-delete-card]")) {
      if (state.openCardId) deleteCard(state.openCardId);
      return;
    }
    const subtaskDelete = t.closest("[data-subtask-delete]");
    if (subtaskDelete) {
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      found.card.subtasks = found.card.subtasks.filter((s) => s.id !== subtaskDelete.dataset.subtaskDelete);
      touch(found.card);
      save();
      renderDrawer(true);
      renderBehind();
      return;
    }

    const cardEl = t.closest("[data-card-id]");
    if (cardEl) {
      openCard(cardEl.dataset.cardId);
      return;
    }

    const shareList = t.closest("[data-share-list]");
    if (shareList) {
      openListShareModal(shareList.dataset.shareList);
      return;
    }
    const copyLink = t.closest("[data-copy-link]");
    if (copyLink) {
      copyText(copyLink.dataset.copyLink);
      return;
    }
    const removeMember = t.closest("[data-remove-member]");
    if (removeMember) {
      const b = board();
      if (!isBoardOwner(b)) return;
      const index = b.members.findIndex((m) => m.id === removeMember.dataset.removeMember);
      if (index === -1) return;
      const [removed] = b.members.splice(index, 1);
      log("removed", `${removed.name} from the board`);
      save();
      renderBehind();
      const returnFocus = state.modalReturnFocus;
      openShareModal();
      state.modalReturnFocus = returnFocus;
      toast(`${removed.name} removed`, "Undo", () => {
        b.members.splice(index, 0, removed);
        save();
        renderBehind();
        if ($("#modal").classList.contains("open")) {
          const focus = state.modalReturnFocus;
          openShareModal();
          state.modalReturnFocus = focus;
        }
      });
      return;
    }
    const removeGuest = t.closest("[data-remove-list-guest]");
    if (removeGuest) {
      const b = board();
      if (!isBoardOwner(b)) return;
      const listId = $("#list-share-form")?.dataset.listId;
      const l = b.lists.find((item) => item.id === listId) || visibleLists(b)[0];
      if (!l) return;
      const index = (l.shares || []).findIndex((g) => g.id === removeGuest.dataset.removeListGuest);
      if (index === -1) return;
      const [removed] = l.shares.splice(index, 1);
      log("removed list guest", `${removed.name} from ${l.name}`);
      save();
      renderBehind();
      const returnFocus = state.modalReturnFocus;
      openListShareModal(l.id);
      state.modalReturnFocus = returnFocus;
      toast(`${removed.name} removed from ${l.name}`, "Undo", () => {
        l.shares.splice(index, 0, removed);
        save();
        renderBehind();
      });
      return;
    }
    if (t.closest("[data-request-access]")) {
      toast(`Access request sent to ${ownerName()}`, "", null);
      closeModal();
      return;
    }
    if (t.closest("[data-export-all]")) {
      exportData(false);
      return;
    }
    if (t.closest("[data-reset-demo]")) {
      resetDemoData();
      return;
    }
    if (t.closest("[data-sign-out]")) {
      closeModal();
      toast("The prototype stays signed in. The live app signs out securely.", "", null);
      return;
    }
    const restore = t.closest("[data-restore-trash]");
    if (restore) {
      closeModal(false);
      restoreTrash(restore.dataset.restoreTrash);
      return;
    }
    const restoreBoard = t.closest("[data-restore-board]");
    if (restoreBoard) {
      restoreArchivedBoard(restoreBoard.dataset.restoreBoard);
      return;
    }
    if (t.closest("[data-empty-trash]")) {
      const b = board();
      confirmModal("Empty the trash?", "Cards, lists and their subtasks are removed permanently. This cannot be undone.", "Empty trash", () => {
        b.trashed = [];
        save();
        renderBehind();
        closeModal(false);
        toast("Trash emptied");
      });
      return;
    }

    if (!t.closest("details.menu")) closeMenus();
  }

  function onSubmit(e) {
    const form = e.target;
    if (!form || !form.id) return;

    if (form.id === "quick-add-form") {
      e.preventDefault();
      if (!canEditCards()) return;
      const listId = form.dataset.listId;
      const input = $("#quick-add-input", form);
      if (!input) return;
      const parsed = parseQuickAdd(input.value);
      if (!parsed.title) {
        input.setCustomValidity("Write a card first");
        input.reportValidity();
        return;
      }
      input.setCustomValidity("");
      state.focusQuickAdd = true;
      addCardToList(listId, parsed.title, { priority: parsed.priority, due: parsed.due });
      return;
    }

    if (form.id === "new-board-form") {
      e.preventDefault();
      const input = $("#new-board-input");
      const name = input.value.trim();
      if (!name) return;
      createBoard(name);
      input.value = "";
      $("#new-board-wrap").classList.add("hidden");
      return;
    }

    if (form.id === "new-list-form") {
      e.preventDefault();
      const input = $("#new-list-input");
      const name = input.value.trim();
      if (!name) return;
      createList(name);
      return;
    }

    if (form.id === "subtask-form") {
      e.preventDefault();
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      const input = $("#new-subtask");
      const title = input.value.trim();
      if (!title) return;
      found.card.subtasks.push({ id: uid("sub"), title: title.slice(0, 120), done: false });
      touch(found.card);
      save();
      renderDrawer(true);
      renderBehind();
      requestAnimationFrame(() => $("#new-subtask")?.focus());
      return;
    }

    if (form.id === "invite-board-form") {
      e.preventDefault();
      const b = board();
      if (!isBoardOwner(b)) return;
      const email = $("#invite-email").value.trim().toLowerCase();
      const role = $("#invite-role").value;
      if (!email || !email.includes("@")) {
        toast("Enter a valid email address", "", null);
        return;
      }
      if (b.members.some((m) => m.email.toLowerCase() === email)) {
        toast("That person is already on the board");
        return;
      }
      const newMember = { id: uid("u"), name: nameFromEmail(email), email, role };
      b.members.push(newMember);
      log("invited", `${newMember.name} as an ${role}`);
      save();
      renderBehind();
      const returnFocus = state.modalReturnFocus;
      openShareModal();
      state.modalReturnFocus = returnFocus;
      toast(`${newMember.name} invited as ${role}`);
      return;
    }

    if (form.id === "list-share-form") {
      e.preventDefault();
      const b = board();
      if (!isBoardOwner(b)) return;
      const listId = form.dataset.listId;
      const l = b.lists.find((item) => item.id === listId);
      if (!l) return;
      const name = $("#list-guest-name").value.trim();
      const email = $("#list-guest-email").value.trim().toLowerCase();
      const role = $("#list-guest-role").value;
      if (!name || !email || !email.includes("@")) {
        toast("Add a name and a valid email", "", null);
        return;
      }
      l.shares = l.shares || [];
      if (l.shares.some((g) => g.email.toLowerCase() === email)) {
        toast("That guest already has access to this list");
        return;
      }
      l.shares.push({ id: uid("u"), name, email, role, token: uid("lst") });
      log("shared", `${l.name} with ${name} as a ${role}`);
      save();
      renderBehind();
      const returnFocus = state.modalReturnFocus;
      openListShareModal(l.id);
      state.modalReturnFocus = returnFocus;
      toast(`${name} now has ${role} access to ${l.name}`);
      return;
    }

    if (form.id === "rename-board-form") {
      e.preventDefault();
      const b = board();
      if (!isBoardOwner(b)) return;
      const input = $("#rename-board-input");
      const name = input.value.trim();
      if (!name) return;
      const old = b.name;
      b.name = name.slice(0, 60);
      log("renamed the board", `${old} to ${b.name}`);
      save();
      closeModal(false);
      render();
      toast("Board renamed");
      return;
    }

    if (form.id === "rename-list-form") {
      e.preventDefault();
      const b = board();
      if (!isBoardOwner(b)) return;
      const listId = form.dataset.listId;
      const l = b.lists.find((item) => item.id === listId);
      if (!l) return;
      const name = $("#rename-list-input").value.trim();
      if (!name) return;
      l.name = name.slice(0, 60);
      log("renamed a list", l.name);
      save();
      closeModal(false);
      render();
      toast("List renamed");
    }
  }

  function onChange(e) {
    const t = e.target;
    const field = t.dataset?.cardField;
    if (field) {
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      const c = found.card;
      if (field === "title") {
        c.title = t.value.trim() || "Untitled card";
        t.value = c.title;
        growTextarea(t, 40);
        touch(c);
        save();
        renderBehind();
      } else if (field === "notes") {
        c.notes = t.value.trim();
        touch(c);
        save();
        renderBehind();
      } else if (field === "due") {
        c.due = t.value || null;
        touch(c);
        save();
        renderBehind();
      } else if (field === "repeat") {
        c.repeat = t.value;
        touch(c);
        save();
        renderBehind();
      } else if (field === "list") {
        moveCardTo(c.id, t.value, null);
      }
      return;
    }

    if (t.id === "drawer-done") {
      setCardDone(t.checked, true);
      return;
    }

    const subtaskId = t.dataset?.subtaskToggle;
    if (subtaskId) {
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      const subtask = found.card.subtasks.find((s) => s.id === subtaskId);
      if (!subtask) return;
      subtask.done = t.checked;
      touch(found.card);
      save();
      t.closest(".subtask-row")?.classList.toggle("is-done", t.checked);
      updateSubtaskUI(found.card);
      renderBehind();
      return;
    }

    const memberRole = t.dataset?.memberRole;
    if (memberRole) {
      const b = board();
      if (!isBoardOwner(b)) return;
      const m = b.members.find((item) => item.id === memberRole);
      if (!m) return;
      m.role = t.value;
      log("changed access for", `${m.name} to ${m.role}`);
      save();
      renderBehind();
      toast(`${m.name} is now ${m.role === "editor" ? "an editor" : "a viewer"}`);
      return;
    }

    const guestRole = t.dataset?.listGuestRole;
    if (guestRole) {
      const b = board();
      if (!isBoardOwner(b)) return;
      const l = visibleLists(b).find((item) => (item.shares || []).some((g) => g.id === guestRole));
      const g = l?.shares.find((item) => item.id === guestRole);
      if (!g) return;
      g.role = t.value;
      save();
      toast(`${g.name} is now a ${g.role} on ${l.name}`);
    }
  }

  function onInput(e) {
    const t = e.target;
    if (t.id === "search-input") {
      state.query = t.value;
      renderHeader();
      renderBoard();
      return;
    }
    if (t.id === "palette-input") {
      state.paletteIndex = 0;
      renderPalette();
      return;
    }
    const field = t.dataset?.cardField;
    if (field === "title" || field === "notes") {
      if (!canEditCards()) return;
      const found = findCard(state.openCardId);
      if (!found) return;
      if (field === "title") {
        found.card.title = t.value.trim() || "Untitled card";
        growTextarea(t, 40);
      } else {
        found.card.notes = t.value;
      }
      touch(found.card);
      save();
      return;
    }
    if (t.id === "quick-add-input") {
      growTextarea(t);
      t.setCustomValidity("");
    }
  }

  function openLayer() {
    const layers = [
      { el: $("#palette"), open: $("#palette").classList.contains("open") },
      { el: $("#modal"), open: $("#modal").classList.contains("open") },
      { el: $("#card-drawer"), open: $("#card-drawer").classList.contains("open") },
    ];
    return layers.find((layer) => layer.open)?.el || null;
  }

  function onKeyDown(e) {
    const paletteOpen = $("#palette").classList.contains("open");
    const layer = openLayer();

    if (e.key === "Tab" && layer) {
      trapFocus(e, layer);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (paletteOpen) closePalette();
      else openPalette();
      return;
    }

    if (paletteOpen) {
      if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const count = state.paletteItems.length;
        if (!count) return;
        state.paletteIndex = (state.paletteIndex + (e.key === "ArrowDown" ? 1 : -1) + count) % count;
        renderPalette();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        runCommand(state.paletteIndex);
      }
      return;
    }

    if (e.key === "Escape") {
      if ($("#modal").classList.contains("open")) {
        closeModal();
        return;
      }
      if ($("#card-drawer").classList.contains("open")) {
        closeDrawer();
        return;
      }
      if ($("#sidebar").classList.contains("open")) {
        closeSidebar();
        return;
      }
      if ($("#quick-add-input")) {
        state.quickAddListId = null;
        state.focusQuickAdd = false;
        renderBoard();
        return;
      }
      if (state.newListOpen) {
        state.newListOpen = false;
        state.focusNewList = false;
        renderBoard();
        return;
      }
      closeMenus();
      const search = $("#search-input");
      if (document.activeElement === search && search.value) {
        search.value = "";
        state.query = "";
        renderHeader();
        renderBoard();
      }
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && document.activeElement?.id === "quick-add-input") {
      e.preventDefault();
      document.activeElement.form?.requestSubmit();
      return;
    }

    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;

    if (!typing && !layer && e.key === "/") {
      e.preventDefault();
      $("#search-input").focus();
      $("#search-input").select();
      return;
    }
    if (!typing && !layer && e.key === "?") {
      e.preventDefault();
      openShortcutsModal();
      return;
    }
    if (!typing && !layer && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "n") {
      const first = visibleLists()[0];
      if (first && canEditCards()) {
        e.preventDefault();
        openQuickAdd(first.id);
      }
      return;
    }

    const active = document.activeElement;
    if (active?.classList?.contains("card") && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openCard(active.dataset.cardId);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const cardEl = active?.closest?.(".card");
      let cardId = cardEl?.dataset.cardId || null;
      if (!cardId && state.openCardId && !typing) cardId = state.openCardId;
      if (cardId && canEditCards()) {
        e.preventDefault();
        moveCardRelative(cardId, e.key === "ArrowLeft" ? -1 : 1);
      }
    }
  }

  function beginDrag(e) {
    const candidate = state.dragCandidate;
    if (!candidate) return;
    const ghost = candidate.el.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.classList.remove("is-dragging", "just-done");
    ghost.removeAttribute("tabindex");
    ghost.removeAttribute("aria-label");
    ghost.style.width = `${candidate.width}px`;
    ghost.style.left = `${e.clientX - candidate.offsetX}px`;
    ghost.style.top = `${e.clientY - candidate.offsetY}px`;
    document.body.appendChild(ghost);
    candidate.el.classList.add("is-dragging");
    document.body.classList.add("is-dragging");
    state.dragOrigin = candidate;
    state.dragGhost = ghost;
    state.dragTarget = null;
  }

  function updateDropTarget(x, y) {
    const hit = document.elementFromPoint(x, y);
    const column = hit?.closest?.(".column");
    if (!column || column.closest(".column-new")) {
      clearDropTarget();
      return;
    }
    const listId = column.dataset.listId;
    if (!listId) {
      clearDropTarget();
      return;
    }
    const cardsEl = $(".cards", column);
    if (!cardsEl) {
      clearDropTarget();
      return;
    }
    $$(".column.drop-target").forEach((el) => {
      if (el !== column) el.classList.remove("drop-target");
    });
    column.classList.add("drop-target");

    let line = state.dragLine;
    if (!line) {
      line = document.createElement("div");
      line.className = "drop-line";
      line.setAttribute("aria-hidden", "true");
      state.dragLine = line;
    }
    const others = $$(".card:not(.is-dragging)", cardsEl);
    let index = others.length;
    for (let i = 0; i < others.length; i += 1) {
      const rect = others[i].getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        index = i;
        break;
      }
    }
    const ref = others[index] || null;
    if (line.parentElement !== cardsEl || line.nextElementSibling !== ref) {
      cardsEl.insertBefore(line, ref);
    }
    state.dragTarget = { listId, index };

    const scroll = $("#board-scroll");
    if (scroll) {
      const rect = scroll.getBoundingClientRect();
      if (x > rect.right - 36) scroll.scrollLeft += 14;
      else if (x < rect.left + 36) scroll.scrollLeft -= 14;
    }
  }

  function clearDropTarget() {
    $$(".column.drop-target").forEach((el) => el.classList.remove("drop-target"));
    if (state.dragLine) {
      state.dragLine.remove();
      state.dragLine = null;
    }
    state.dragTarget = null;
  }

  function cleanupDrag() {
    document.body.classList.remove("is-dragging");
    if (state.dragGhost) {
      state.dragGhost.remove();
      state.dragGhost = null;
    }
    if (state.dragOrigin?.el) state.dragOrigin.el.classList.remove("is-dragging");
    clearDropTarget();
    state.dragOrigin = null;
    state.dragCandidate = null;
  }

  function finishDrag(commit) {
    const origin = state.dragOrigin;
    const target = state.dragTarget;
    if (!origin) {
      state.dragCandidate = null;
      return;
    }
    const source = findCard(origin.cardId);
    const sourceListId = source?.list.id;
    const sourceListName = source?.list.name;
    const destination = target ? visibleLists().find((l) => l.id === target.listId) : null;
    cleanupDrag();
    state.suppressClickUntil = Date.now() + 280;
    if (!commit || !target || !destination) return;
    const moved = moveCardTo(origin.cardId, target.listId, target.index, true);
    if (moved && sourceListId !== target.listId) {
      log("moved", `“${source?.card.title || "Card"}” to ${destination.name}`);
      save();
      toast(`Moved to “${destination.name}”`);
    } else if (!moved && sourceListId !== target.listId) {
      toast(`Could not move that card`, "", null);
    }
    if (moved && sourceListId === target.listId && sourceListName) {
      /* Reorders stay quiet; manual order is the feedback. */
    }
  }

  function onPointerDown(e) {
    if (!canEditCards()) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const cardEl = e.target.closest?.(".card");
    if (!cardEl) return;
    if (e.target.closest("button, a, summary, input, textarea, select")) return;
    if (state.sort !== "manual") return;
    if (state.filter !== "all" || state.query.trim()) return;
    if (openLayer()) return;
    const rect = cardEl.getBoundingClientRect();
    state.dragCandidate = {
      el: cardEl,
      cardId: cardEl.dataset.cardId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      pointerId: e.pointerId,
    };
  }

  function onPointerMove(e) {
    const candidate = state.dragCandidate;
    if (!candidate) return;
    if (!state.dragOrigin) {
      if (Math.hypot(e.clientX - candidate.startX, e.clientY - candidate.startY) < 7) return;
      beginDrag(e);
    }
    if (!state.dragOrigin || !state.dragGhost) return;
    e.preventDefault();
    state.dragGhost.style.left = `${e.clientX - state.dragOrigin.offsetX}px`;
    state.dragGhost.style.top = `${e.clientY - state.dragOrigin.offsetY}px`;
    updateDropTarget(e.clientX, e.clientY);
  }

  function onPointerUp() {
    if (state.dragOrigin) {
      finishDrag(true);
      return;
    }
    state.dragCandidate = null;
  }

  function onPointerCancel() {
    if (state.dragOrigin) finishDrag(false);
    else state.dragCandidate = null;
  }

  function syncSearchPlaceholder() {
    const input = $("#search-input");
    if (!input) return;
    input.placeholder = window.matchMedia("(max-width: 460px)").matches
      ? "Search cards…"
      : "Search cards on this board…";
  }

  function init() {
    if (!state.boards.some((b) => b.id === state.activeBoardId)) {
      state.activeBoardId = state.boards[0]?.id || "";
    }
    applyTheme();
    syncSearchPlaceholder();
    render();
    window.addEventListener("resize", syncSearchPlaceholder);
    document.addEventListener("click", onDocumentClick);
    document.addEventListener("submit", onSubmit);
    document.addEventListener("change", onChange);
    document.addEventListener("input", onInput);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    document.documentElement.dataset.boardReady = "true";
  }

  init();
})();
