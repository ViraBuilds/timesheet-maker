/* ==========================================================================
   Timesheet Maker — app.js
   Vanilla JavaScript, no dependencies, no backend.
   All data stays in the browser's localStorage. See README.md for details.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     Constants
  ------------------------------------------------------------------ */
  var STORAGE_KEY = 'timesheet-maker:data';
  var SAMPLE_DISMISSED_KEY = 'timesheet-maker:sample-dismissed';
  var DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR'];

  /* ------------------------------------------------------------------
     Small helpers
  ------------------------------------------------------------------ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function clampNum(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function numOr(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function trimNum(n) { return String(round2(n)); }

  function fmtH(n) { return round2(n).toFixed(2); }

  function fmtMoney(n) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: state.currency }).format(n);
    } catch (e) {
      return round2(n).toFixed(2) + ' ' + state.currency;
    }
  }

  function parseISO(iso) {
    var p = String(iso).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function toISO(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }
  function addDays(iso, n) {
    var d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  function mondayOf(iso) {
    var d = parseISO(iso);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return toISO(d);
  }
  function todayISO() { return toISO(new Date()); }
  function fmtDateHuman(iso) {
    var d = parseISO(iso);
    return DAY_SHORT[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()];
  }
  function fmtRange(mon) {
    var a = parseISO(mon);
    var b = parseISO(addDays(mon, 6));
    return 'Mon ' + a.getDate() + ' ' + MONTHS_SHORT[a.getMonth()] +
      ' \u2013 Sun ' + b.getDate() + ' ' + MONTHS_SHORT[b.getMonth()] + ' ' + b.getFullYear();
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function minsOf(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
    if (!m) return null;
    var h = +m[1], mm = +m[2];
    if (h > 23 || mm > 59) return null;
    return h * 60 + mm;
  }

  /* ------------------------------------------------------------------
     State: shape, normalize, load, save
  ------------------------------------------------------------------ */
  var state = null;
  var saveTimer = null;
  var savedTimer = null;
  var toastTimer = null;
  var lastInvoice = null;

  function defaultOT() {
    return { enabled: false, dailyEnabled: true, dailyThreshold: 8, weeklyEnabled: true, weeklyThreshold: 40, multiplier: 1.5 };
  }

  function blankState() {
    return {
      schemaVersion: 1,
      currency: 'USD',
      theme: (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light',
      weekStart: mondayOf(todayISO()),
      projects: [],
      entries: [],
      settings: { overtime: defaultOT() },
      isSample: false
    };
  }

  function normalizeProject(p) {
    if (!p || typeof p !== 'object') return null;
    return {
      id: String(p.id || uid()),
      name: String(p.name == null ? '' : p.name).trim() || 'Untitled project',
      client: String(p.client == null ? '' : p.client).trim(),
      rate: Math.max(0, numOr(p.rate, 0))
    };
  }

  function normalizeEntry(e) {
    if (!e || typeof e !== 'object') return null;
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? e.date : null;
    var hours = (e.hours === null || e.hours === undefined || e.hours === '') ? null : numOr(e.hours, null);
    return {
      id: String(e.id || uid()),
      date: date,
      projectId: e.projectId ? String(e.projectId) : '',
      task: String(e.task == null ? '' : e.task),
      mode: e.mode === 'range' ? 'range' : 'hours',
      hours: hours,
      start: /^\d{2}:\d{2}$/.test(String(e.start || '')) ? e.start : '',
      end: /^\d{2}:\d{2}$/.test(String(e.end || '')) ? e.end : '',
      billable: e.billable !== false
    };
  }

  function normalizeState(raw) {
    var s = blankState();
    if (!raw || typeof raw !== 'object') return s;
    if (CURRENCIES.indexOf(raw.currency) !== -1) s.currency = raw.currency;
    if (raw.theme === 'light' || raw.theme === 'dark') s.theme = raw.theme;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw.weekStart || ''))) s.weekStart = mondayOf(raw.weekStart);
    if (Array.isArray(raw.projects)) s.projects = raw.projects.map(normalizeProject).filter(Boolean);
    if (Array.isArray(raw.entries)) s.entries = raw.entries.map(normalizeEntry).filter(Boolean);
    if (raw.settings && typeof raw.settings === 'object' && raw.settings.overtime) {
      var o = raw.settings.overtime, t = s.settings.overtime;
      t.enabled = !!o.enabled;
      t.dailyEnabled = o.dailyEnabled !== false;
      t.weeklyEnabled = o.weeklyEnabled !== false;
      t.dailyThreshold = clampNum(numOr(o.dailyThreshold, 8), 0, 24);
      t.weeklyThreshold = clampNum(numOr(o.weeklyThreshold, 40), 0, 168);
      t.multiplier = clampNum(numOr(o.multiplier, 1.5), 1, 10);
    }
    s.isSample = !!raw.isSample;
    return s;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) { /* corrupted or unavailable storage: fall through */ }
    return null;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      flashSaved();
    } catch (e) { /* storage full or blocked: app keeps working in memory */ }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 250);
  }

  function flashSaved() {
    var el = $('#save-status');
    if (!el) return;
    el.textContent = 'Saved';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { el.textContent = ''; }, 1600);
  }

  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); t.textContent = ''; }, 3500);
  }

  function userEdited() {
    if (state && state.isSample) {
      state.isSample = false;
      renderBanner();
      scheduleSave();
    }
  }

  /* ------------------------------------------------------------------
     Sample data (loaded on first visit, clearly labelled)
  ------------------------------------------------------------------ */
  function sampleState() {
    var s = blankState();
    s.isSample = true;
    var mon = s.weekStart;
    var p1 = { id: uid(), name: 'Website Redesign', client: 'Acme Studio', rate: 85 };
    var p2 = { id: uid(), name: 'Brand Identity', client: 'Globex Ltd', rate: 60 };
    var p3 = { id: uid(), name: 'Consulting', client: 'Initech Inc', rate: 120 };
    s.projects = [p1, p2, p3];
    function E(offset, projectId, task, mode, hours, start, end, billable) {
      return {
        id: uid(),
        date: addDays(mon, offset),
        projectId: projectId,
        task: task,
        mode: mode,
        hours: mode === 'hours' ? hours : null,
        start: start || '',
        end: end || '',
        billable: billable !== false
      };
    }
    s.entries = [
      E(0, p1.id, 'Sprint planning + component build', 'range', null, '09:00', '17:00', true),
      E(0, p3.id, 'Evening architecture call', 'hours', 2, '', '', true),
      E(1, p1.id, 'Checkout page styling', 'hours', 7.5, '', '', true),
      E(2, p1.id, 'CMS integration', 'hours', 8, '', '', true),
      E(2, p2.id, 'Admin and invoicing (internal)', 'hours', 1.5, '', '', false),
      E(3, p2.id, 'Logo concepts round 2', 'range', null, '09:30', '12:30', true),
      E(3, p3.id, 'Client workshop prep', 'hours', 4, '', '', true),
      E(4, p1.id, 'Bug fixes and deploy', 'hours', 7, '', '', true),
      E(4, p2.id, 'Team review meeting', 'hours', 2, '', '', false),
      E(6, p3.id, 'Proposal draft for next sprint', 'hours', 3, '', '', true)
    ];
    s.settings.overtime = { enabled: true, dailyEnabled: true, dailyThreshold: 8, weeklyEnabled: true, weeklyThreshold: 40, multiplier: 1.5 };
    return s;
  }

  /* ------------------------------------------------------------------
     Core calculations (pure functions — also used by tests)
  ------------------------------------------------------------------ */
  function projectsById(st) {
    var m = {};
    st.projects.forEach(function (p) { m[p.id] = p; });
    return m;
  }

  /* Returns {hours: number|null, error: string|null, rate, known, amount} */
  function entryStatus(entry, pmap) {
    var p = pmap[entry.projectId];
    var res = { hours: null, error: null, rate: p ? p.rate : 0, known: !!p, amount: 0 };
    if (entry.mode === 'range') {
      if (!entry.start || !entry.end) {
        res.error = 'Enter a start and an end time.';
        return res;
      }
      var sm = minsOf(entry.start), em = minsOf(entry.end);
      if (sm == null || em == null) {
        res.error = 'Enter a valid start and end time.';
        return res;
      }
      var diff = em - sm;
      if (diff <= 0) {
        res.error = 'End time must be after start time (overnight shifts are not supported).';
        return res;
      }
      if (diff > 24 * 60) {
        res.error = 'A single entry cannot exceed 24 hours.';
        return res;
      }
      res.hours = round2(diff / 60);
    } else {
      var h = Number(entry.hours);
      if (entry.hours === null || entry.hours === undefined || entry.hours === '' || !isFinite(h)) {
        res.error = 'Enter the hours worked.';
        return res;
      }
      if (h <= 0) {
        res.error = 'Hours must be greater than 0 (negative hours are not allowed).';
        return res;
      }
      if (h > 24) {
        res.error = 'A single entry cannot exceed 24 hours.';
        return res;
      }
      res.hours = round2(h);
    }
    res.amount = (entry.billable && res.known) ? round2(res.hours * res.rate) : 0;
    return res;
  }

  function computeOvertime(days, weekTotal, weekBillable, weekAmount, ot) {
    var res = {
      enabled: !!ot.enabled,
      dailyEnabled: !!ot.dailyEnabled,
      weeklyEnabled: !!ot.weeklyEnabled,
      dailyThreshold: ot.dailyThreshold,
      weeklyThreshold: ot.weeklyThreshold,
      multiplier: ot.multiplier,
      dailyByDay: days.map(function () { return 0; }),
      billableDailyByDay: days.map(function () { return 0; }),
      dailyHours: 0,
      billableDailyHours: 0,
      weeklyHours: 0,
      billableWeeklyHours: 0,
      totalHours: 0,
      billableTotalHours: 0,
      avgRate: 0,
      premium: 0,
      notes: []
    };
    if (!ot.enabled) {
      res.notes.push('Overtime tracking is off. Turn it on under Settings to count hours above your thresholds.');
      return res;
    }
    if (ot.dailyEnabled) {
      days.forEach(function (d, i) {
        var over = Math.max(0, round2(d.total - ot.dailyThreshold));
        res.dailyByDay[i] = over;
        res.dailyHours = round2(res.dailyHours + over);
        res.billableDailyByDay[i] = Math.min(over, d.billable);
        res.billableDailyHours = round2(res.billableDailyHours + res.billableDailyByDay[i]);
      });
    } else {
      res.notes.push('Daily threshold is unchecked \u2014 only weekly overtime is counted.');
    }
    var remaining = round2(weekTotal - res.dailyHours);
    if (ot.weeklyEnabled) {
      res.weeklyHours = Math.max(0, round2(remaining - ot.weeklyThreshold));
    } else {
      res.notes.push('Weekly threshold is unchecked \u2014 only daily overtime is counted.');
    }
    res.billableWeeklyHours = Math.min(res.weeklyHours, Math.max(0, round2(weekBillable - res.billableDailyHours)));
    res.totalHours = round2(res.dailyHours + res.weeklyHours);
    res.billableTotalHours = round2(res.billableDailyHours + res.billableWeeklyHours);
    res.avgRate = weekBillable > 0 ? round2(weekAmount / weekBillable) : 0;
    res.premium = (res.billableTotalHours > 0 && res.multiplier > 1)
      ? round2(res.billableTotalHours * res.avgRate * (res.multiplier - 1))
      : 0;

    if (!ot.dailyEnabled && !ot.weeklyEnabled) {
      res.notes.push('Overtime is on, but both the daily and the weekly threshold are unchecked \u2014 no overtime is counted.');
    }
    days.forEach(function (d, i) {
      if (res.dailyByDay[i] > 0) {
        res.notes.push(d.short + ' ' + fmtDateHuman(d.iso) + ': ' + fmtH(d.total) + ' h worked \u2212 ' +
          fmtH(ot.dailyThreshold) + ' h daily threshold = ' + fmtH(res.dailyByDay[i]) + ' h daily overtime.');
      }
    });
    if (ot.weeklyEnabled && res.weeklyHours > 0) {
      res.notes.push('Week: ' + fmtH(weekTotal) + ' h total \u2212 ' + fmtH(res.dailyHours) + ' h daily overtime = ' +
        fmtH(remaining) + ' h remaining \u2212 ' + fmtH(ot.weeklyThreshold) + ' h weekly threshold = ' +
        fmtH(res.weeklyHours) + ' h weekly overtime.');
    } else if (ot.weeklyEnabled && ot.dailyEnabled) {
      res.notes.push('Week: ' + fmtH(remaining) + ' h remaining after daily overtime is at or under the ' +
        fmtH(ot.weeklyThreshold) + ' h weekly threshold \u2014 no weekly overtime.');
    }
    if (res.totalHours > 0) {
      res.notes.push('Premium: ' + fmtH(res.billableTotalHours) + ' billable overtime hours \u00d7 ' +
        fmtMoney(res.avgRate) + ' average billable rate \u00d7 (' + trimNum(res.multiplier) + ' \u2212 1) = ' +
        fmtMoney(res.premium) + ' extra above the normal billable amount.');
      if (res.billableTotalHours < res.totalHours) {
        res.notes.push(fmtH(round2(res.totalHours - res.billableTotalHours)) +
          ' overtime hours are non-billable, so they count as hours but earn no premium.');
      }
    }
    return res;
  }

  /* Computes everything for one Monday-Sunday week. */
  function computeWeek(st, weekStartIso) {
    var pmap = projectsById(st);
    var ot = st.settings.overtime;
    var days = [];
    var i, iso, entries, list, total, billable, invalid;

    for (i = 0; i < 7; i++) {
      iso = addDays(weekStartIso, i);
      entries = st.entries.filter(function (e) { return e.date === iso; });
      list = entries.map(function (e) { return { entry: e, status: entryStatus(e, pmap) }; });
      total = 0; billable = 0; invalid = 0;
      list.forEach(function (it) {
        if (it.status.error) { invalid++; return; }
        total += it.status.hours;
        if (it.entry.billable) billable += it.status.hours;
      });
      days.push({
        iso: iso,
        name: DAY_NAMES[i],
        short: DAY_SHORT[i],
        items: list,
        total: round2(total),
        billable: round2(billable),
        nonBillable: round2(total - billable),
        invalid: invalid
      });
    }

    var weekTotal = round2(days.reduce(function (a, d) { return a + d.total; }, 0));
    var weekBillable = round2(days.reduce(function (a, d) { return a + d.billable; }, 0));
    var weekNonBillable = round2(weekTotal - weekBillable);

    var projMap = {};
    st.projects.forEach(function (p) {
      projMap[p.id] = { id: p.id, name: p.name, client: p.client, rate: p.rate, hours: 0, billableHours: 0, amount: 0 };
    });
    var unassigned = { id: '', name: '(no project assigned)', client: '', rate: 0, hours: 0, billableHours: 0, amount: 0 };
    days.forEach(function (d) {
      d.items.forEach(function (it) {
        if (it.status.error) return;
        var key = (it.entry.projectId && projMap[it.entry.projectId]) ? it.entry.projectId : '';
        var bucket = key ? projMap[key] : unassigned;
        bucket.hours = round2(bucket.hours + it.status.hours);
        if (it.entry.billable) {
          bucket.billableHours = round2(bucket.billableHours + it.status.hours);
          bucket.amount = round2(bucket.amount + it.status.amount);
        }
      });
    });
    var projectTotals = Object.keys(projMap).map(function (k) { return projMap[k]; });
    if (unassigned.hours > 0) projectTotals.push(unassigned);
    projectTotals.sort(function (a, b) { return a.name.localeCompare(b.name); });
    var amount = round2(projectTotals.reduce(function (a, p) { return a + p.amount; }, 0));

    var otRes = computeOvertime(days, weekTotal, weekBillable, amount, ot);

    return {
      weekStart: weekStartIso,
      days: days,
      week: { total: weekTotal, billable: weekBillable, nonBillable: weekNonBillable, amount: amount },
      projects: projectTotals,
      ot: otRes,
      invalidCount: days.reduce(function (a, d) { return a + d.invalid; }, 0)
    };
  }

  /* ------------------------------------------------------------------
     CSV / invoice / backup builders (pure — also used by tests)
  ------------------------------------------------------------------ */
  function csvField(v) {
    var s = String(v == null ? '' : v);
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildCSV(st, weekStartIso) {
    var wk = computeWeek(st, weekStartIso);
    var pmap = projectsById(st);
    var rows = [];
    rows.push(['# Timesheet Maker CSV']);
    rows.push(['# Week', weekStartIso, 'to', addDays(weekStartIso, 6)]);
    rows.push(['# Generated', new Date().toISOString()]);
    rows.push(['# Currency', st.currency]);
    if (st.isSample) rows.push(['# Data', 'SAMPLE']);
    rows.push([]);
    rows.push(['Section', 'Date', 'Day', 'Project', 'Client', 'Task', 'Mode', 'Start', 'End', 'Hours', 'Billable', 'Rate', 'Amount']);
    wk.days.forEach(function (d) {
      d.items.forEach(function (it) {
        var p = pmap[it.entry.projectId];
        rows.push([
          'Entry', d.iso, d.short,
          p ? p.name : '(no project assigned)',
          p ? p.client : '',
          it.entry.task,
          it.entry.mode === 'range' ? 'start-end' : 'hours',
          it.entry.start, it.entry.end,
          it.status.error ? '' : fmtH(it.status.hours),
          it.entry.billable ? 'yes' : 'no',
          p ? p.rate : 0,
          it.status.error ? '' : fmtH(it.status.amount)
        ]);
      });
    });
    rows.push([]);
    rows.push(['Section', 'Date', 'Day', 'Total hours', 'Billable hours', 'Non-billable hours', 'Daily overtime hours']);
    wk.days.forEach(function (d, i) {
      rows.push(['Day', d.iso, d.short, fmtH(d.total), fmtH(d.billable), fmtH(d.nonBillable), fmtH(wk.ot.dailyByDay[i])]);
    });
    rows.push([]);
    rows.push(['Section', 'Project', 'Client', 'Hours', 'Billable hours', 'Amount']);
    wk.projects.forEach(function (p) {
      rows.push(['Project', p.name, p.client, fmtH(p.hours), fmtH(p.billableHours), fmtH(p.amount)]);
    });
    rows.push([]);
    rows.push(['Section', 'Metric', 'Value']);
    rows.push(['Week', 'Total hours', fmtH(wk.week.total)]);
    rows.push(['Week', 'Billable hours', fmtH(wk.week.billable)]);
    rows.push(['Week', 'Non-billable hours', fmtH(wk.week.nonBillable)]);
    rows.push(['Week', 'Billable amount', fmtH(wk.week.amount) + ' ' + st.currency]);
    rows.push(['Week', 'Overtime hours', fmtH(wk.ot.totalHours)]);
    rows.push(['Week', 'Overtime premium', fmtH(wk.ot.premium) + ' ' + st.currency]);
    rows.push(['Week', 'Grand total', fmtH(round2(wk.week.amount + wk.ot.premium)) + ' ' + st.currency]);
    return rows.map(function (r) { return r.map(csvField).join(','); }).join('\r\n') + '\r\n';
  }

  /* Invoice-ready line items grouped by project (client + rate live on the project). */
  function buildInvoiceItems(st, weekStartIso) {
    var wk = computeWeek(st, weekStartIso);
    var items = [];
    wk.projects.forEach(function (p) {
      if (p.id && p.billableHours > 0) {
        items.push({
          description: p.name + (p.client ? ' \u2014 ' + p.client : ''),
          hours: p.billableHours,
          rate: p.rate,
          amount: p.amount
        });
      }
    });
    if (wk.ot.premium > 0 && wk.ot.billableTotalHours > 0) {
      items.push({
        description: 'Overtime premium (' + fmtH(wk.ot.billableTotalHours) + ' h above daily/weekly thresholds at ' +
          trimNum(wk.ot.multiplier) + 'x, extra above the base rate already listed)',
        hours: wk.ot.billableTotalHours,
        rate: round2(wk.ot.premium / wk.ot.billableTotalHours),
        amount: wk.ot.premium
      });
    }
    var total = round2(items.reduce(function (a, i) { return a + i.amount; }, 0));
    var lines = [['Description', 'Qty', 'Unit price', 'Amount'].join('\t')];
    items.forEach(function (it) {
      lines.push([it.description, fmtH(it.hours), fmtH(it.rate), fmtH(it.amount)].join('\t'));
    });
    return {
      items: items,
      total: total,
      tsv: lines.join('\n'),
      weekStart: wk.weekStart,
      weekEnd: addDays(wk.weekStart, 6),
      currency: st.currency
    };
  }

  function invoiceItemsCSV(inv) {
    var rows = [['Description', 'Qty', 'Unit price', 'Amount']];
    inv.items.forEach(function (it) {
      rows.push([it.description, fmtH(it.hours), fmtH(it.rate), fmtH(it.amount)]);
    });
    rows.push(['Total', '', '', fmtH(inv.total)]);
    return rows.map(function (r) { return r.map(csvField).join(','); }).join('\r\n') + '\r\n';
  }

  function invoicePlainText(inv) {
    var lines = ['Timesheet ' + fmtRange(inv.weekStart) + ' (' + inv.currency + ')'];
    inv.items.forEach(function (it) {
      lines.push(it.description + ': ' + fmtH(it.hours) + ' h x ' + fmtH(it.rate) + ' = ' + fmtH(it.amount) + ' ' + inv.currency);
    });
    lines.push('Total: ' + fmtH(inv.total) + ' ' + inv.currency);
    return lines.join('\n');
  }

  function download(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function importJSONText(text) {
    var o = JSON.parse(text);
    if (!o || typeof o !== 'object' || !Array.isArray(o.projects) || !Array.isArray(o.entries)) {
      throw new Error('Not a Timesheet Maker backup');
    }
    return normalizeState(o);
  }

  /* ------------------------------------------------------------------
     Rendering
  ------------------------------------------------------------------ */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var btn = $('#theme-toggle');
    if (btn) btn.textContent = state.theme === 'dark' ? 'Light mode' : 'Dark mode';
  }

  function renderWeekLabel() {
    $('#week-label').textContent = fmtRange(state.weekStart);
    var p = $('#week-picker');
    if (p && p.value !== state.weekStart) p.value = state.weekStart;
  }

  function renderBanner() {
    var b = $('#banner');
    if (!b) return;
    if (state.isSample) {
      b.hidden = false;
      b.innerHTML =
        '<span class="banner-tag">SAMPLE DATA</span>' +
        '<span>These are example projects and hours so you can try the app. Anything you type is saved only in this browser.</span>' +
        '<button type="button" class="btn" data-action="clear-sample">Clear sample data</button>';
    } else {
      b.hidden = true;
      b.innerHTML = '';
    }
  }

  function renderEmptyState() {
    var empty = state.projects.length === 0 && state.entries.length === 0;
    var host = $('#empty-state');
    var days = $('#days');
    host.hidden = !empty;
    days.hidden = empty;
    if (empty) {
      host.innerHTML =
        '<h2>Your timesheet is empty</h2>' +
        '<p>Add a project with an hourly rate, then log hours under each day. Everything stays in this browser &mdash; no account, no uploads.</p>' +
        '<div class="row">' +
        '<button type="button" class="btn btn-primary" data-action="load-sample">Load sample data</button>' +
        '<button type="button" class="btn" data-action="add-project">Add a project</button>' +
        '</div>';
    }
  }

  function dayMetaHTML(d, otHours) {
    var html = '<span class="day-hours">' + fmtH(d.total) + ' h</span>';
    if (d.billable > 0) html += '<span class="day-billable">' + fmtH(d.billable) + ' h billable</span>';
    if (otHours > 0) html += '<span class="ot-badge">+' + fmtH(otHours) + ' h OT</span>';
    if (d.invalid) html += '<span class="invalid-badge">' + d.invalid + ' need fixing</span>';
    return html;
  }

  function entryHTML(e, st) {
    var pmap = projectsById(state);
    var p = pmap[e.projectId];
    var opts = ['<option value=""' + (e.projectId ? '' : ' selected') + '>\u2014 Select project \u2014</option>'];
    state.projects.forEach(function (pr) {
      opts.push('<option value="' + esc(pr.id) + '"' + (pr.id === e.projectId ? ' selected' : '') + '>' +
        esc(pr.name || 'Untitled project') + '</option>');
    });
    var timeBits;
    if (e.mode === 'hours') {
      timeBits = '<input class="e-hours" type="number" min="0" max="24" step="0.25" inputmode="decimal" placeholder="0.00" value="' +
        (e.hours == null ? '' : esc(String(e.hours))) + '" aria-label="Hours worked">';
    } else {
      timeBits =
        '<input class="e-start" type="time" value="' + esc(e.start) + '" aria-label="Start time">' +
        '<span class="time-dash" aria-hidden="true">\u2013</span>' +
        '<input class="e-end" type="time" value="' + esc(e.end) + '" aria-label="End time">' +
        '<span class="e-duration"' + (st.hours != null && !st.error ? '' : ' hidden') + '>' +
        (st.hours != null && !st.error ? '= ' + fmtH(st.hours) + ' h' : '') + '</span>';
    }
    return '<div class="entry' + (st.error ? ' has-error' : '') + '" data-id="' + esc(e.id) + '">' +
      '<div class="e-row1">' +
        '<select class="e-project" aria-label="Project">' + opts.join('') + '</select>' +
        '<span class="e-client' + (p ? '' : ' is-missing') + '">' + (p ? esc(p.client) : 'no project') + '</span>' +
        '<label class="e-billable"><input class="e-billable-check" type="checkbox"' + (e.billable ? ' checked' : '') + '> Billable</label>' +
        '<button type="button" class="btn-icon" data-action="delete-entry" data-id="' + esc(e.id) + '" aria-label="Delete this entry">Delete</button>' +
      '</div>' +
      '<div class="e-row2">' +
        '<input class="e-task" type="text" value="' + esc(e.task) + '" placeholder="Task / note" maxlength="200" aria-label="Task or note">' +
        '<div class="e-time">' +
          '<div class="mode-switch" role="group" aria-label="How time is entered">' +
            '<button type="button" class="mode-btn' + (e.mode === 'hours' ? ' active' : '') + '" aria-pressed="' + (e.mode === 'hours') + '" data-action="mode-hours">Hours</button>' +
            '<button type="button" class="mode-btn' + (e.mode === 'range' ? ' active' : '') + '" aria-pressed="' + (e.mode === 'range') + '" data-action="mode-range">Start\u2013End</button>' +
          '</div>' + timeBits +
        '</div>' +
        '<span class="e-amount">' + (!st.error && st.hours != null && e.billable && st.amount > 0 ? fmtMoney(st.amount) : '') + '</span>' +
      '</div>' +
      '<p class="e-error" role="alert"' + (st.error ? '' : ' hidden') + '>' + (st.error ? esc(st.error) : '') + '</p>' +
    '</div>';
  }

  function renderDays() {
    var wk = computeWeek(state, state.weekStart);
    var parts = [];
    wk.days.forEach(function (d, i) {
      var h = '<section class="day-card" data-date="' + d.iso + '">' +
        '<div class="day-head">' +
          '<h2>' + d.name + ' <span class="day-date">' + fmtDateHuman(d.iso) + '</span></h2>' +
          '<div class="day-meta">' + dayMetaHTML(d, wk.ot.dailyByDay[i]) + '</div>' +
        '</div>';
      if (!d.items.length) {
        h += '<p class="day-empty">No entries yet.</p>';
      } else {
        h += '<div class="entries">' + d.items.map(function (it) { return entryHTML(it.entry, it.status); }).join('') + '</div>';
      }
      h += '<button type="button" class="btn" data-action="add-entry" data-date="' + d.iso + '">+ Add entry</button>';
      h += '</section>';
      parts.push(h);
    });
    $('#days').innerHTML = parts.join('');
  }

  function totRow(key, label, value, extraClass) {
    return '<div class="tot' + (extraClass ? ' ' + extraClass : '') + '"><dt>' + label + '</dt><dd data-test="' + key + '">' + value + '</dd></div>';
  }

  function renderSummary(wk) {
    wk = wk || computeWeek(state, state.weekStart);
    var o = wk.ot;
    var grand = round2(wk.week.amount + o.premium);
    var html =
      '<dl class="tot-list">' +
        totRow('week-total', 'Total hours', fmtH(wk.week.total) + ' h') +
        totRow('week-billable', 'Billable hours', fmtH(wk.week.billable) + ' h') +
        totRow('week-nonbillable', 'Non-billable hours', fmtH(wk.week.nonBillable) + ' h') +
        '<div class="tot-spacer" role="presentation"></div>' +
        totRow('billable-amount', 'Billable amount', fmtMoney(wk.week.amount)) +
        totRow('ot-hours', 'Overtime hours', fmtH(o.totalHours) + ' h') +
        totRow('ot-split', '\u2514 daily + weekly', fmtH(o.dailyHours) + ' + ' + fmtH(o.weeklyHours) + ' h') +
        totRow('ot-premium', 'Overtime premium', fmtMoney(o.premium)) +
        '<div class="tot-spacer" role="presentation"></div>' +
        totRow('grand-total', 'Grand total', fmtMoney(grand), 'grand') +
      '</dl>' +
      '<p class="hint">Grand total = billable amount + overtime premium. The premium is the extra pay above the normal rate for billable overtime hours' +
      (o.enabled ? ' at ' + trimNum(o.multiplier) + '\u00d7.' : '.') + '</p>' +
      '<h3>Hours by day</h3>' +
      '<table class="mini-table"><thead><tr>' +
        '<th scope="col">Day</th><th scope="col" class="num">Total</th><th scope="col" class="num">Billable</th><th scope="col" class="num">OT</th>' +
      '</tr></thead><tbody>' +
      wk.days.map(function (d, i) {
        return '<tr data-date="' + d.iso + '"><th scope="row">' + d.short + ' ' + parseISO(d.iso).getDate() + '</th>' +
          '<td class="num">' + fmtH(d.total) + '</td><td class="num">' + fmtH(d.billable) + '</td>' +
          '<td class="num' + (o.dailyByDay[i] > 0 ? ' ot' : '') + '">' + (o.dailyByDay[i] > 0 ? fmtH(o.dailyByDay[i]) : '\u2014') + '</td></tr>';
      }).join('') +
      '<tr class="sum-row"><th scope="row">Week</th><td class="num">' + fmtH(wk.week.total) + '</td><td class="num">' +
        fmtH(wk.week.billable) + '</td><td class="num">' + fmtH(o.dailyHours) + '</td></tr>' +
      '</tbody></table>' +
      '<h3>By project / client</h3>' +
      (wk.projects.length
        ? '<table class="mini-table"><thead><tr>' +
          '<th scope="col">Project</th><th scope="col" class="num">Hours</th><th scope="col" class="num">Billable</th><th scope="col" class="num">Amount</th>' +
          '</tr></thead><tbody>' +
          wk.projects.map(function (p) {
            return '<tr data-pid="' + esc(p.id) + '"><th scope="row">' + esc(p.name) +
              (p.client ? '<span class="sub"> \u2014 ' + esc(p.client) + '</span>' : '') + '</th>' +
              '<td class="num">' + fmtH(p.hours) + '</td><td class="num">' + fmtH(p.billableHours) + '</td>' +
              '<td class="num">' + fmtMoney(p.amount) + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<p class="muted">No projects yet.</p>') +
      '<h3>Overtime <span class="ot-state ' + (o.enabled ? 'on' : 'off') + '">' + (o.enabled ? 'on' : 'off') + '</span></h3>' +
      '<ul class="ot-notes">' +
      (o.notes.length ? o.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') : '<li>No overtime this week.</li>') +
      '</ul>';
    $('#summary').innerHTML = html;
  }

  function renderProjects() {
    var host = $('#projects');
    if (!state.projects.length) {
      host.innerHTML = '<p class="muted">No projects yet. A project can be a client with an hourly rate.</p>';
      return;
    }
    host.innerHTML = state.projects.map(function (p) {
      return '<div class="project-row" data-id="' + esc(p.id) + '">' +
        '<input class="p-name" type="text" value="' + esc(p.name) + '" placeholder="Project name" aria-label="Project name" maxlength="120">' +
        '<input class="p-client" type="text" value="' + esc(p.client) + '" placeholder="Client" aria-label="Client" maxlength="120">' +
        '<label class="p-rate-label">Rate <input class="p-rate" type="number" min="0" step="0.01" inputmode="decimal" value="' + p.rate + '" aria-label="Hourly rate for ' + esc(p.name) + '"> /h</label>' +
        '<button type="button" class="btn-icon" data-action="delete-project" data-id="' + esc(p.id) + '" aria-label="Delete project ' + esc(p.name) + '">Delete</button>' +
      '</div>';
    }).join('');
  }

  function syncOtDisabled() {
    var on = state.settings.overtime.enabled;
    var box = $('#ot-opts');
    if (box) box.classList.toggle('disabled', !on);
    ['#ot-daily-enabled', '#ot-daily-threshold', '#ot-weekly-enabled', '#ot-weekly-threshold', '#ot-multiplier'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.disabled = !on;
    });
  }

  function renderSettings() {
    $('#currency').value = state.currency;
    var ot = state.settings.overtime;
    $('#ot-enabled').checked = ot.enabled;
    $('#ot-daily-enabled').checked = ot.dailyEnabled;
    $('#ot-weekly-enabled').checked = ot.weeklyEnabled;
    $('#ot-daily-threshold').value = String(ot.dailyThreshold);
    $('#ot-weekly-threshold').value = String(ot.weeklyThreshold);
    $('#ot-multiplier').value = String(ot.multiplier);
    syncOtDisabled();
  }

  function renderPrint(wk) {
    wk = wk || computeWeek(state, state.weekStart);
    var pmap = projectsById(state);
    var grand = round2(wk.week.amount + wk.ot.premium);
    var html = '<div class="print-head"><h1>Weekly timesheet</h1>' +
      '<p class="print-sub">' + fmtRange(state.weekStart) + ' &middot; Generated ' + todayISO() +
      ' &middot; Currency: ' + esc(state.currency) +
      (state.isSample ? ' <span class="sample-tag">SAMPLE DATA</span>' : '') + '</p></div>';

    html += '<h2 class="print-section-title">Time entries</h2>';
    html += '<table class="print-table"><thead><tr><th>Date</th><th>Day</th><th>Project</th><th>Client</th><th>Task</th><th>Start</th><th>End</th><th class="num">Hours</th><th>Billable</th><th class="num">Amount</th></tr></thead><tbody>';
    var any = false;
    wk.days.forEach(function (d) {
      d.items.forEach(function (it) {
        any = true;
        var p = pmap[it.entry.projectId];
        html += '<tr><td>' + d.iso + '</td><td>' + d.short + '</td><td>' + (p ? esc(p.name) : '<em>no project</em>') +
          '</td><td>' + (p ? esc(p.client) : '') + '</td><td>' + esc(it.entry.task) + '</td>' +
          '<td>' + esc(it.entry.start) + '</td><td>' + esc(it.entry.end) + '</td>' +
          '<td class="num">' + (it.status.error ? '<em>invalid</em>' : fmtH(it.status.hours)) + '</td>' +
          '<td>' + (it.entry.billable ? 'Yes' : 'No') + '</td>' +
          '<td class="num">' + (it.status.error ? '' : fmtH(it.status.amount)) + '</td></tr>';
      });
    });
    if (!any) html += '<tr><td colspan="10">No entries this week.</td></tr>';
    html += '</tbody></table>';

    html += '<h2 class="print-section-title">Hours by day</h2>';
    html += '<table class="print-table"><thead><tr><th>Day</th><th class="num">Total</th><th class="num">Billable</th><th class="num">Non-billable</th><th class="num">Daily OT</th></tr></thead><tbody>';
    wk.days.forEach(function (d, i) {
      html += '<tr><td>' + d.short + ' ' + fmtDateHuman(d.iso) + '</td><td class="num">' + fmtH(d.total) +
        '</td><td class="num">' + fmtH(d.billable) + '</td><td class="num">' + fmtH(d.nonBillable) +
        '</td><td class="num">' + (wk.ot.dailyByDay[i] > 0 ? fmtH(wk.ot.dailyByDay[i]) : '-') + '</td></tr>';
    });
    html += '</tbody></table>';

    html += '<h2 class="print-section-title">Hours by project / client</h2>';
    html += '<table class="print-table"><thead><tr><th>Project</th><th>Client</th><th class="num">Hours</th><th class="num">Billable</th><th class="num">Amount</th></tr></thead><tbody>';
    wk.projects.forEach(function (p) {
      html += '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.client) + '</td><td class="num">' + fmtH(p.hours) +
        '</td><td class="num">' + fmtH(p.billableHours) + '</td><td class="num">' + fmtH(p.amount) + '</td></tr>';
    });
    html += '</tbody></table>';

    function pRow(label, value) { return '<tr><td>' + label + '</td><td class="num">' + value + '</td></tr>'; }
    html += '<h2 class="print-section-title">Week totals</h2>';
    html += '<table class="print-totals"><tbody>' +
      pRow('Total hours', fmtH(wk.week.total) + ' h') +
      pRow('Billable hours', fmtH(wk.week.billable) + ' h') +
      pRow('Non-billable hours', fmtH(wk.week.nonBillable) + ' h') +
      pRow('Billable amount', fmtH(wk.week.amount) + ' ' + esc(state.currency)) +
      pRow('Overtime hours (' + fmtH(wk.ot.dailyHours) + ' daily + ' + fmtH(wk.ot.weeklyHours) + ' weekly)', fmtH(wk.ot.totalHours) + ' h') +
      pRow('Overtime premium', fmtH(wk.ot.premium) + ' ' + esc(state.currency)) +
      '<tr class="grand"><td>Grand total (billable amount + overtime premium)</td><td class="num">' + fmtH(grand) + ' ' + esc(state.currency) + '</td></tr>' +
      '</tbody></table>';

    html += '<ul class="print-notes">' + wk.ot.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
    html += '<p class="print-foot">Generated with Timesheet Maker (free, browser-only). Overtime rules vary by contract and country &mdash; verify before using for payroll or invoicing.</p>';
    $('#print-area').innerHTML = html;
  }

  function renderAll() {
    applyTheme();
    renderWeekLabel();
    renderBanner();
    renderSettings();
    renderProjects();
    renderDays();
    renderSummary();
    renderPrint();
    renderEmptyState();
  }

  /* In-place refresh that does not rebuild inputs (keeps focus while typing). */
  function updateRowLive(row, it, pmap) {
    var st = it.status, e = it.entry;
    row.classList.toggle('has-error', !!st.error);
    var err = $('.e-error', row);
    if (err) {
      if (st.error) { err.textContent = st.error; err.removeAttribute('hidden'); }
      else { err.setAttribute('hidden', ''); err.textContent = ''; }
    }
    var dur = $('.e-duration', row);
    if (dur) {
      if (e.mode === 'range' && st.hours != null && !st.error) {
        dur.textContent = '= ' + fmtH(st.hours) + ' h';
        dur.removeAttribute('hidden');
      } else {
        dur.setAttribute('hidden', '');
      }
    }
    var amt = $('.e-amount', row);
    if (amt) amt.textContent = (!st.error && st.hours != null && e.billable && st.amount > 0) ? fmtMoney(st.amount) : '';
    var client = $('.e-client', row);
    if (client) {
      var p = pmap[e.projectId];
      client.textContent = p ? (p.client || '') : 'no project';
      client.classList.toggle('is-missing', !p);
    }
  }

  function refreshLive() {
    var wk = computeWeek(state, state.weekStart);
    var byId = {};
    wk.days.forEach(function (d) { d.items.forEach(function (it) { byId[it.entry.id] = it; }); });
    var pmap = projectsById(state);
    wk.days.forEach(function (d, i) {
      var card = document.querySelector('#days .day-card[data-date="' + d.iso + '"]');
      if (!card) return;
      var meta = $('.day-meta', card);
      if (meta) meta.innerHTML = dayMetaHTML(d, wk.ot.dailyByDay[i]);
      $all('.entry', card).forEach(function (row) {
        var it = byId[row.getAttribute('data-id')];
        if (it) updateRowLive(row, it, pmap);
      });
    });
    renderSummary(wk);
    renderPrint(wk);
    renderEmptyState();
    scheduleSave();
  }

  /* ------------------------------------------------------------------
     Actions
  ------------------------------------------------------------------ */
  function findEntry(id) {
    for (var i = 0; i < state.entries.length; i++) if (state.entries[i].id === id) return state.entries[i];
    return null;
  }
  function findProject(id) {
    for (var i = 0; i < state.projects.length; i++) if (state.projects[i].id === id) return state.projects[i];
    return null;
  }

  function setWeek(iso) {
    state.weekStart = mondayOf(iso);
    renderAll();
    saveState();
  }

  function addEntry(date) {
    var e = {
      id: uid(), date: date,
      projectId: state.projects.length ? state.projects[0].id : '',
      task: '', mode: 'hours', hours: null, start: '', end: '', billable: true
    };
    state.entries.push(e);
    userEdited();
    renderAll();
    var card = document.querySelector('#days .day-card[data-date="' + date + '"]');
    if (card) {
      var rows = $all('.entry', card);
      var row = rows[rows.length - 1];
      if (row) { var sel = $('.e-project', row); if (sel) sel.focus(); }
    }
    scheduleSave();
  }

  function deleteEntry(id) {
    state.entries = state.entries.filter(function (e) { return e.id !== id; });
    renderAll();
    scheduleSave();
  }

  function setEntryMode(id, mode) {
    var e = findEntry(id);
    if (!e) return;
    e.mode = mode;
    userEdited();
    renderAll();
    var row = document.querySelector('.entry[data-id="' + id + '"]');
    if (row) {
      var target = mode === 'hours' ? $('.e-hours', row) : $('.e-start', row);
      if (target) target.focus();
    }
    scheduleSave();
  }

  function addProject() {
    var p = { id: uid(), name: '', client: '', rate: 0 };
    state.projects.push(p);
    userEdited();
    renderAll();
    var rows = $all('#projects .project-row');
    var row = rows[rows.length - 1];
    if (row) { var inp = $('.p-name', row); if (inp) inp.focus(); }
    scheduleSave();
  }

  function deleteProject(id) {
    var p = findProject(id);
    if (!p) return;
    var n = state.entries.filter(function (e) { return e.projectId === id; }).length;
    var msg = 'Delete project "' + (p.name || 'Untitled project') + '"' +
      (n ? ' and its ' + n + ' time entr' + (n === 1 ? 'y' : 'ies') + ' (in every week)?' : '?');
    if (!window.confirm(msg)) return;
    state.projects = state.projects.filter(function (x) { return x.id !== id; });
    state.entries = state.entries.filter(function (e) { return e.projectId !== id; });
    renderAll();
    saveState();
  }

  function clearAllData() {
    if (!window.confirm('Remove the sample projects and entries from this browser?')) return;
    state = blankState();
    try { localStorage.setItem(SAMPLE_DISMISSED_KEY, '1'); } catch (e) { /* ignore */ }
    saveState();
    renderAll();
  }

  function loadSample() {
    state = sampleState();
    saveState();
    renderAll();
  }

  function resetAll() {
    if (!window.confirm('Reset everything? All projects, entries and settings saved in this browser will be deleted.')) return;
    state = blankState();
    try { localStorage.setItem(SAMPLE_DISMISSED_KEY, '1'); } catch (e) { /* ignore */ }
    saveState();
    renderAll();
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState(); /* save immediately: a click is not a typing burst */
  }

  function exportCSV() {
    download('timesheet-' + state.weekStart + '.csv', buildCSV(state, state.weekStart), 'text/csv;charset=utf-8');
    toast('Week CSV downloaded.');
  }

  function exportJSON() {
    download('timesheet-backup-' + todayISO() + '.json', JSON.stringify(state, null, 2), 'application/json');
    toast('JSON backup downloaded.');
  }

  function openInvoice() {
    lastInvoice = buildInvoiceItems(state, state.weekStart);
    $('#invoice-range').textContent = 'Week ' + fmtRange(state.weekStart) + ' \u00b7 currency: ' + state.currency;
    var host = $('#invoice-table-host');
    if (lastInvoice.items.length) {
      var rows = '<table class="items-table"><thead><tr>' +
        '<th scope="col">Description</th><th scope="col" class="num">Qty (hours)</th>' +
        '<th scope="col" class="num">Unit price</th><th scope="col" class="num">Amount</th>' +
        '</tr></thead><tbody>';
      lastInvoice.items.forEach(function (it) {
        rows += '<tr><td>' + esc(it.description) + '</td><td class="num">' + fmtH(it.hours) +
          '</td><td class="num">' + fmtH(it.rate) + '</td><td class="num">' + fmtH(it.amount) + '</td></tr>';
      });
      rows += '</tbody><tfoot><tr><td>Total</td><td class="num"></td><td class="num"></td><td class="num">' +
        fmtH(lastInvoice.total) + '</td></tr></tfoot></table>';
      host.innerHTML = rows;
    } else {
      host.innerHTML = '<p class="muted">No billable line items this week. Add entries marked as billable, with a project that has a rate.</p>';
    }
    $('#invoice-tsv').value = lastInvoice.tsv;
    var dlg = $('#invoice-dialog');
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function closeInvoice() {
    var dlg = $('#invoice-dialog');
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  }

  function copyText(str, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      toast(ok ? okMsg : 'Copy failed \u2014 select the text in the dialog and copy it manually.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }

  /* ------------------------------------------------------------------
     Event wiring
  ------------------------------------------------------------------ */
  function onActionClick(ev) {
    var btn = ev.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.getAttribute('data-action')) {
      case 'prev-week': setWeek(addDays(state.weekStart, -7)); break;
      case 'next-week': setWeek(addDays(state.weekStart, 7)); break;
      case 'this-week': setWeek(mondayOf(todayISO())); break;
      case 'theme': toggleTheme(); break;
      case 'print': window.print(); break;
      case 'add-entry': addEntry(btn.getAttribute('data-date')); break;
      case 'delete-entry': deleteEntry(btn.getAttribute('data-id')); break;
      case 'mode-hours': {
        var r1 = btn.closest('.entry');
        if (r1) setEntryMode(r1.getAttribute('data-id'), 'hours');
        break;
      }
      case 'mode-range': {
        var r2 = btn.closest('.entry');
        if (r2) setEntryMode(r2.getAttribute('data-id'), 'range');
        break;
      }
      case 'add-project': addProject(); break;
      case 'add-project-empty': addProject(); break;
      case 'delete-project': deleteProject(btn.getAttribute('data-id')); break;
      case 'clear-sample': clearAllData(); break;
      case 'load-sample': loadSample(); break;
      case 'reset-all': resetAll(); break;
      case 'export-csv': exportCSV(); break;
      case 'export-json': exportJSON(); break;
      case 'import-json': $('#import-file').click(); break;
      case 'open-invoice': openInvoice(); break;
      case 'close-invoice': closeInvoice(); break;
      case 'copy-tsv': copyText($('#invoice-tsv').value, 'Tab-separated rows copied \u2014 paste them into the invoice items table.'); break;
      case 'copy-plain': copyText(invoicePlainText(lastInvoice || buildInvoiceItems(state, state.weekStart)), 'Plain-text line items copied.'); break;
      case 'download-items-csv': {
        var inv = lastInvoice || buildInvoiceItems(state, state.weekStart);
        download('invoice-items-' + state.weekStart + '.csv', invoiceItemsCSV(inv), 'text/csv;charset=utf-8');
        toast('Invoice items CSV downloaded.');
        break;
      }
    }
  }

  function onDaysInput(e) {
    var row = e.target.closest('.entry');
    if (!row) return;
    var entry = findEntry(row.getAttribute('data-id'));
    if (!entry) return;
    var cls = e.target.classList;
    if (cls.contains('e-task')) entry.task = e.target.value;
    else if (cls.contains('e-hours')) {
      var v = e.target.value;
      entry.hours = (v === '' || !isFinite(Number(v))) ? null : Number(v);
    }
    else if (cls.contains('e-start')) entry.start = e.target.value;
    else if (cls.contains('e-end')) entry.end = e.target.value;
    else return;
    userEdited();
    refreshLive();
  }

  function onDaysChange(e) {
    var row = e.target.closest('.entry');
    if (!row) return;
    var entry = findEntry(row.getAttribute('data-id'));
    if (!entry) return;
    if (e.target.classList.contains('e-project')) entry.projectId = e.target.value;
    else if (e.target.classList.contains('e-billable-check')) entry.billable = e.target.checked;
    else return;
    userEdited();
    refreshLive();
  }

  function onProjectsInput(e) {
    var row = e.target.closest('.project-row');
    if (!row) return;
    var p = findProject(row.getAttribute('data-id'));
    if (!p) return;
    var cls = e.target.classList;
    if (cls.contains('p-name')) {
      p.name = e.target.value;
      renderDays();
      renderSummary();
      renderPrint();
    } else if (cls.contains('p-client')) {
      p.client = e.target.value;
      refreshLive();
    } else if (cls.contains('p-rate')) {
      var n = Number(e.target.value);
      p.rate = (e.target.value !== '' && isFinite(n) && n >= 0) ? n : 0;
      refreshLive();
    } else return;
    userEdited();
    scheduleSave();
  }

  function bindNumInput(sel, key, min, max) {
    $(sel).addEventListener('input', function (e) {
      var n = Number(e.target.value);
      if (isFinite(n)) {
        state.settings.overtime[key] = n;
        renderDays(); renderSummary(); renderPrint();
        scheduleSave();
      }
    });
    $(sel).addEventListener('change', function (e) {
      var n = clampNum(numOr(e.target.value, 0), min, max);
      state.settings.overtime[key] = n;
      e.target.value = String(n);
      renderDays(); renderSummary(); renderPrint();
      scheduleSave();
    });
  }

  function onImportFile(ev) {
    var f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var next = importJSONText(String(reader.result));
        if (!window.confirm('Replace the data currently saved in this browser with the imported backup?')) return;
        next.isSample = false;
        state = next;
        renderAll();
        saveState();
        toast('Backup imported.');
      } catch (err) {
        window.alert('That file does not look like a Timesheet Maker JSON backup.');
      }
    };
    reader.readAsText(f);
  }

  function bindEvents() {
    document.addEventListener('click', onActionClick);
    $('#days').addEventListener('input', onDaysInput);
    $('#days').addEventListener('change', onDaysChange);
    $('#projects').addEventListener('input', onProjectsInput);
    $('#week-picker').addEventListener('change', function (e) {
      if (e.target.value) setWeek(e.target.value);
      else e.target.value = state.weekStart;
    });
    $('#currency').addEventListener('change', function (e) {
      state.currency = e.target.value;
      userEdited();
      renderAll();
      saveState();
    });
    $('#ot-enabled').addEventListener('change', function (e) {
      state.settings.overtime.enabled = e.target.checked;
      syncOtDisabled();
      userEdited();
      renderDays(); renderSummary(); renderPrint();
      scheduleSave();
    });
    ['#ot-daily-enabled', '#ot-weekly-enabled'].forEach(function (sel) {
      $(sel).addEventListener('change', function (e) {
        var key = sel === '#ot-daily-enabled' ? 'dailyEnabled' : 'weeklyEnabled';
        state.settings.overtime[key] = e.target.checked;
        userEdited();
        renderDays(); renderSummary(); renderPrint();
        scheduleSave();
      });
    });
    bindNumInput('#ot-daily-threshold', 'dailyThreshold', 0, 24);
    bindNumInput('#ot-weekly-threshold', 'weeklyThreshold', 0, 168);
    bindNumInput('#ot-multiplier', 'multiplier', 1, 10);
    $('#import-file').addEventListener('change', onImportFile);
  }

  /* ------------------------------------------------------------------
     Init
  ------------------------------------------------------------------ */
  function init() {
    var saved = loadState();
    var dismissed = false;
    try { dismissed = localStorage.getItem(SAMPLE_DISMISSED_KEY) === '1'; } catch (e) { /* ignore */ }
    if (saved) state = saved;
    else if (!dismissed) state = sampleState();
    else state = blankState();
    bindEvents();
    renderAll();
    saveState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* ------------------------------------------------------------------
     Test / debugging hooks (harmless in production, used by the test suite)
  ------------------------------------------------------------------ */
  window.__ts = {
    version: '1.0.0',
    getState: function () { return JSON.parse(JSON.stringify(state)); },
    setStateRaw: function (raw) { state = normalizeState(raw); renderAll(); saveState(); },
    computeWeek: function (st, ws) { return computeWeek(st || state, ws || state.weekStart); },
    entryStatus: function (e) { return entryStatus(e, projectsById(state)); },
    buildCSV: function (st, ws) { return buildCSV(st || state, ws || state.weekStart); },
    buildInvoiceItems: function (st, ws) { return buildInvoiceItems(st || state, ws || state.weekStart); },
    importJSONText: function (text) { var next = importJSONText(text); next.isSample = false; state = next; renderAll(); saveState(); return true; },
    mondayOf: mondayOf,
    addDays: addDays,
    todayISO: todayISO,
    round2: round2,
    fmtH: fmtH
  };
})();
