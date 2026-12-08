/* ============================================================
   Homeschool Planner — application logic
   Plain script, no dependencies, no network calls.
   All data lives in localStorage on this device only.
   ============================================================ */
(function () {
  'use strict';

  var STORAGE_KEY = 'homeschool-planner-v1';

  var STARTER_SUBJECTS = ['Math', 'Language Arts', 'Reading', 'Writing', 'Science', 'History & Social Studies', 'Art & Music', 'PE & Life Skills'];

  /* Generic starter reminders only — the requirements list is a
     personal checklist, not legal advice (stated in the UI). Ids
     are stable ('r-0'...) so checkmarks survive edits. */
  var REQ_STARTERS = [
    'File any notice or registration our state or district requires',
    'Keep attendance records for each learner',
    'Keep a portfolio of work samples for each learner',
    'Record the subjects covered for each learner',
    'Save assessment or test results, if our state requires them',
    'Keep immunization or exemption records, if required',
    'Note our state\u2019s renewal or re-filing date'
  ];

  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']; // lesson grid columns
  var ATT_MARKS = ['', 'P', 'H', 'A'];           // tap cycle

  function uid(prefix) {
    return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  }

  function emptyData() {
    return {
      family: { name: '', year: '' },
      students: [],        // { id, name, grade, interests, goals, notes }
      subjects: STARTER_SUBJECTS.map(function (n) { return { id: uid('sub'), name: n, archived: false }; }), // { id, name, archived } — ids are stable for life; removal ARCHIVES, never deletes (HS-QA-02)
      planCells: {},       // 'studentId|YYYY-MM-DD|subjectId|dayIdx' -> text
      planNotes: {},       // 'studentId|YYYY-MM-DD' -> text
      attendance: {},      // studentId -> { 'YYYY-MM-DD': 'P'|'H'|'A' }
      grades: [],          // { id, studentId, subject, title, score, max } (score/max as strings)
      portfolio: [],       // { id, studentId, item, location }
      books: [],           // { id, studentId, title, status }
      recordsNotes: '',
      reqChecks: {},       // starter/custom id -> bool
      reqCustom: []        // { id, text }
    };
  }

  /* ---------- data hygiene ---------- */
  function isPlainObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }

  function normalize(parsed) {
    var base = emptyData();
    if (!isPlainObj(parsed)) return base;
    if (isPlainObj(parsed.family)) {
      base.family.name = str(parsed.family.name);
      base.family.year = str(parsed.family.year);
    }
    if (Array.isArray(parsed.students)) {
      base.students = parsed.students.filter(isPlainObj).map(function (s) {
        return { id: str(s.id) || uid('stu'), name: str(s.name), grade: str(s.grade),
                 interests: str(s.interests), goals: str(s.goals), notes: str(s.notes) };
      });
    }
    /* Subjects: an ARRAY in the record is authoritative at any
       length — including empty. A saved record with zero subjects
       is a real state (everything archived or a custom setup), not
       a missing group: only a record with NO subjects array at all
       falls back to the factory starters (HS-QA-02). The archived
       flag is preserved so archived subjects keep their identity. */
    if (Array.isArray(parsed.subjects)) {
      base.subjects = parsed.subjects.filter(isPlainObj).map(function (s) {
        return { id: str(s.id) || uid('sub'), name: str(s.name), archived: s.archived === true };
      }).filter(function (s) { return s.name; });
    }
    if (isPlainObj(parsed.planCells)) {
      Object.keys(parsed.planCells).forEach(function (k) {
        if (typeof parsed.planCells[k] === 'string') base.planCells[k] = parsed.planCells[k];
      });
    }
    if (isPlainObj(parsed.planNotes)) {
      Object.keys(parsed.planNotes).forEach(function (k) {
        if (typeof parsed.planNotes[k] === 'string') base.planNotes[k] = parsed.planNotes[k];
      });
    }
    if (isPlainObj(parsed.attendance)) {
      Object.keys(parsed.attendance).forEach(function (sid) {
        var days = parsed.attendance[sid];
        if (!isPlainObj(days)) return;
        var clean = {};
        Object.keys(days).forEach(function (dk) {
          if (ATT_MARKS.indexOf(days[dk]) > 0) clean[dk] = days[dk];
        });
        base.attendance[sid] = clean;
      });
    }
    if (Array.isArray(parsed.grades)) {
      base.grades = parsed.grades.filter(isPlainObj).map(function (g) {
        return { id: str(g.id) || uid('grd'), studentId: str(g.studentId), subject: str(g.subject),
                 title: str(g.title), score: str(g.score), max: str(g.max) };
      });
    }
    if (Array.isArray(parsed.portfolio)) {
      base.portfolio = parsed.portfolio.filter(isPlainObj).map(function (p) {
        return { id: str(p.id) || uid('por'), studentId: str(p.studentId), item: str(p.item), location: str(p.location) };
      });
    }
    if (Array.isArray(parsed.books)) {
      base.books = parsed.books.filter(isPlainObj).map(function (b) {
        return { id: str(b.id) || uid('bok'), studentId: str(b.studentId), title: str(b.title), status: str(b.status) };
      });
    }
    base.recordsNotes = str(parsed.recordsNotes);
    if (isPlainObj(parsed.reqChecks)) {
      Object.keys(parsed.reqChecks).forEach(function (k) {
        if (typeof parsed.reqChecks[k] === 'boolean') base.reqChecks[k] = parsed.reqChecks[k];
      });
    }
    if (Array.isArray(parsed.reqCustom)) {
      base.reqCustom = parsed.reqCustom.filter(isPlainObj).map(function (it) {
        return { id: str(it.id) || uid('req'), text: str(it.text) };
      }).filter(function (it) { return it.text; });
    }
    return base;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyData();
      return normalize(JSON.parse(raw));
    } catch (e) { return emptyData(); }
  }

  var data = load();
  var savedTimer = null;

  function save() {
    var warn = document.getElementById('save-warning');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      if (warn) warn.hidden = true;
      var note = document.getElementById('saved-note');
      note.classList.add('show');
      clearTimeout(savedTimer);
      savedTimer = setTimeout(function () { note.classList.remove('show'); }, 1800);
    } catch (e) {
      if (warn) warn.hidden = false;
    }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function autoGrow(el) {
    el.style.height = 'auto';
    /* +10 epsilon: scrollHeight excludes the border, and measuring
       flush left the last line sitting half-cut at the field edge. */
    el.style.height = Math.min(el.scrollHeight + 10, 320) + 'px';
  }

  /* ---------- dates ----------
     Calendar-day arithmetic from year/month/day components via
     Date.UTC, which has no daylight saving — spans crossing a DST
     change still return exact calendar days. */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function addDays(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }
  function mondayOf(d) {
    var dow = (d.getDay() + 6) % 7; // Mon = 0
    return addDays(d, -dow);
  }
  function fmtDay(d) { return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function fmtFull(d) { return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); }

  /* ---------- view state ---------- */
  var activeStudentId = data.students.length ? data.students[0].id : '';
  var viewMonday = mondayOf(todayStart());
  var nowD = new Date();
  var viewYear = nowD.getFullYear();
  var viewMonth = nowD.getMonth();

  function activeStudent() {
    for (var i = 0; i < data.students.length; i++) {
      if (data.students[i].id === activeStudentId) return data.students[i];
    }
    return data.students[0] || null;
  }
  function studentName(id) {
    for (var i = 0; i < data.students.length; i++) {
      if (data.students[i].id === id) return data.students[i].name || 'Unnamed student';
    }
    return 'Former student';
  }

  /* ---------- subject lifecycle (HS-QA-02) ----------
     Subjects are never deleted. Removing one ARCHIVES it: the
     entry (and its stable id) stays in the record, its existing
     lesson cells stay printable for their weeks, and adding a
     subject with the same name again restores the archived entry
     with its ORIGINAL id — no orphaned lessons, no duplicate ids. */
  function activeSubjects() {
    return data.subjects.filter(function (s) { return !s.archived; });
  }

  /* ---------- subject cues (APP-QA-V1 Check 2) ----------
     Each subject gets a designed cue in the weekly grid: a color
     chip with an inline SVG glyph, matched by name. Matching is
     ordered — "Language Arts" must win over plain "language",
     "Art & Music" over music. Everything is inline (symbols in
     index.html); no external assets, no fonts, offline-safe. */
  var SUBJECT_CUES = [
    { re: /language arts/i, icon: 'i-subj-language', color: '#6d28d9' },
    { re: /math|algebra|geometry|arithmetic|calculus/i, icon: 'i-subj-math', color: '#2b6cb0' },
    { re: /science|biology|chemistry|physics|nature/i, icon: 'i-subj-science', color: '#0e7c86' },
    { re: /histor|social studies|geograph|civics/i, icon: 'i-subj-history', color: '#9c4221' },
    { re: /reading|literature|phonics|book club/i, icon: 'i-subj-reading', color: '#a86e14' },
    { re: /writing|composition|handwriting|spelling|grammar|journal/i, icon: 'i-subj-writing', color: '#4f46e5' },
    { re: /art|drawing|painting|craft/i, icon: 'i-subj-art', color: '#b83280' },
    { re: /music|piano|choir|violin|guitar/i, icon: 'i-subj-music', color: '#805ad5' },
    { re: /\bpe\b|physical|life skills|health|sports?\b/i, icon: 'i-subj-pe', color: '#c05621' },
    { re: /language|spanish|french|german|latin|mandarin/i, icon: 'i-subj-language', color: '#6d28d9' }
  ];
  var SUBJECT_CUE_FALLBACK = { icon: 'i-subj-other', color: '#5f7263' };
  function subjectCue(name) {
    for (var i = 0; i < SUBJECT_CUES.length; i++) {
      if (SUBJECT_CUES[i].re.test(name || '')) return SUBJECT_CUES[i];
    }
    return SUBJECT_CUE_FALLBACK;
  }
  function subjectByName(name) {
    var want = (name || '').trim().toLowerCase();
    if (!want) return null;
    for (var i = 0; i < data.subjects.length; i++) {
      if ((data.subjects[i].name || '').trim().toLowerCase() === want) return data.subjects[i];
    }
    return null;
  }
  /* The factory subject list is exactly the starters, in order,
     none archived. ANY deviation — a custom subject added, a
     starter archived or missing, a reorder — means the user has
     built a setup of their own (used by the sample-load guard). */
  function subjectsDifferFromFactory(subjects) {
    var list = subjects || [];
    if (list.length !== STARTER_SUBJECTS.length) return true;
    for (var i = 0; i < STARTER_SUBJECTS.length; i++) {
      if (!list[i] || list[i].name !== STARTER_SUBJECTS[i] || list[i].archived) return true;
    }
    return false;
  }

  /* ---------- scalar bindings (family + records notes) ---------- */
  function bindScalars() {
    document.querySelectorAll('[data-bind]').forEach(function (input) {
      var path = input.getAttribute('data-bind');
      var parts = path.split('.');
      var target = parts.length === 2 ? data[parts[0]] : data;
      var key = parts.length === 2 ? parts[1] : parts[0];
      input.value = target[key] || '';
      if (input.dataset.bound) return;
      input.dataset.bound = '1';
      input.addEventListener('input', function () {
        var p = input.getAttribute('data-bind').split('.');
        if (p.length === 2) data[p[0]][p[1]] = input.value; else data[p[0]] = input.value;
        save();
        /* The school-year label drives the attendance totals range;
           refresh them as it is typed. */
        if (path === 'family.year') renderAttendance();
        if (input.classList.contains('autogrow')) autoGrow(input);
      });
      if (input.classList.contains('autogrow')) setTimeout(function () { autoGrow(input); }, 0);
    });
  }

  /* ---------- student tabs (shared by plan / attendance / grades) ---------- */
  function renderTabs(containerId) {
    var box = document.getElementById(containerId);
    if (!box) return;
    box.innerHTML = '';
    var st = activeStudent();
    if (st) activeStudentId = st.id;
    data.students.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', s.id === activeStudentId ? 'true' : 'false');
      b.innerHTML = esc(s.name || 'Unnamed student') + (s.grade ? ' <small>&middot; ' + esc(s.grade) + '</small>' : '');
      b.addEventListener('click', function () {
        activeStudentId = s.id;
        renderAll();
        /* renderAll rebuilds the tab lists; hand focus to the
           newly selected tab in THIS list instead of dropping it
           to BODY (APP-QA-V1 Check 4). */
        var nb = box.querySelector('.tab[aria-selected="true"]');
        if (nb) nb.focus({ preventScroll: true });
      });
      box.appendChild(b);
    });
  }
  function renderAllTabs() {
    renderTabs('tabs-plan');
    renderTabs('tabs-attendance');
    renderTabs('tabs-grades');
  }

  /* The active student is named in words at the top of each
     section (APP-QA-V1 Check 1) — a selected tab alone was too
     easy to miss, and work landed under the wrong child. */
  function setForLine(id, verb) {
    var el = document.getElementById(id);
    if (!el) return;
    var st = activeStudent();
    el.textContent = st
      ? verb + ': ' + (st.name || 'Unnamed student') + (st.grade ? ' \u00b7 ' + st.grade : '')
      : '';
    el.hidden = !st;
  }

  function noStudentHTML(what) {
    return '<div class="empty-state"><svg aria-hidden="true"><use href="#i-plus"/></svg><p>Add a student above first — then you can ' + esc(what) + '.</p></div>';
  }

  /* ---------- students ---------- */
  var STUDENT_FIELDS = [
    { key: 'name', label: 'Name or initials', placeholder: 'e.g. Maya', full: false },
    { key: 'grade', label: 'Learning year / level', placeholder: 'e.g. Grade 4', full: false },
    { key: 'interests', label: 'Interests and strengths', placeholder: 'Think about when this learner feels engaged.', full: true },
    { key: 'goals', label: 'Skills to grow', placeholder: 'Name a small next step and an observable sign of progress.', full: true },
    { key: 'notes', label: 'Supports, resources & routines', placeholder: 'Materials, times, or people that support this learner.', full: true }
  ];

  function renderStudents() {
    var qs = document.getElementById('quick-start');
    if (qs) qs.hidden = data.students.length > 0;
    var box = document.getElementById('list-students');
    box.innerHTML = '';
    if (!data.students.length) {
      box.innerHTML = '<div class="empty-state"><svg aria-hidden="true"><use href="#i-plus"/></svg><p>No students yet. Add your first learner to start planning.</p></div>';
      return;
    }
    data.students.forEach(function (s, idx) {
      var wrap = document.createElement('div');
      wrap.className = 'row-item';
      var title = document.createElement('p');
      title.className = 'row-title';
      title.textContent = 'Learner ' + (idx + 1) + (s.name ? ' — ' + s.name : '');
      wrap.appendChild(title);
      var grid = document.createElement('div');
      grid.className = 'grid';
      STUDENT_FIELDS.forEach(function (f) {
        var label = document.createElement('label');
        label.className = 'field' + (f.full ? ' full' : '');
        var span = document.createElement('span');
        span.textContent = f.label;
        var input = document.createElement('textarea');
        input.className = 'autogrow';
        input.rows = 1;
        input.value = s[f.key] || '';
        input.placeholder = f.placeholder;
        input.setAttribute('aria-label', f.label);
        input.addEventListener('input', function () {
          s[f.key] = input.value;
          save();
          autoGrow(input);
          title.textContent = 'Learner ' + (idx + 1) + (s.name ? ' — ' + s.name : '');
          renderAllTabs();
          setForLine('for-plan', 'Planning for');
          setForLine('for-attendance', 'Attendance for');
          setForLine('for-grades', 'Grades for');
        });
        label.appendChild(span);
        label.appendChild(input);
        grid.appendChild(label);
        setTimeout(function () { autoGrow(input); }, 0);
      });
      wrap.appendChild(grid);
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-remove';
      remove.textContent = 'Remove student';
      remove.addEventListener('click', function () {
        if (!window.confirm('Remove ' + (s.name || 'this student') + '? Their plan entries, attendance, and grades stay in your backup records but will no longer be shown.')) return;
        data.students.splice(idx, 1);
        if (activeStudentId === s.id) activeStudentId = data.students.length ? data.students[0].id : '';
        save();
        renderAll();
      });
      wrap.appendChild(remove);
      box.appendChild(wrap);
    });
  }

  /* Adding a student (APP-QA-V1 Check 1): only the VERY FIRST
     student becomes active automatically — there is nothing else
     to show yet. Every later add leaves the active student exactly
     as it was: silently switching made parents file plans,
     attendance, and grades under the wrong child. The new row is
     focused so it can be named right away, wherever they are. */
  function addStudent() {
    var s = { id: uid('stu'), name: '', grade: '', interests: '', goals: '', notes: '' };
    var isFirst = data.students.length === 0;
    data.students.push(s);
    if (isFirst) activeStudentId = s.id;
    save();
    renderAll();
    var rows = document.querySelectorAll('#list-students .row-item');
    var lastRow = rows[rows.length - 1];
    var last = lastRow && lastRow.querySelector('textarea');
    if (last) {
      last.focus();
      last.scrollIntoView({ block: 'center' });
    }
  }
  document.getElementById('btn-add-student').addEventListener('click', addStudent);
  document.getElementById('btn-add-student-top').addEventListener('click', addStudent);

  /* ---------- weekly lesson plan ---------- */
  function planKey(studentId, subjectId, dayIdx) {
    return studentId + '|' + dayKey(viewMonday) + '|' + subjectId + '|' + dayIdx;
  }
  function planNoteKey(studentId) {
    return studentId + '|' + dayKey(viewMonday);
  }

  var planFadeSync = null;
  window.addEventListener('resize', function () { if (planFadeSync) planFadeSync(); });

  function renderPlan() {
    var label = document.getElementById('plan-week-label');
    var fri = addDays(viewMonday, 4);
    var thisMon = mondayOf(todayStart());
    var suffix = dayKey(viewMonday) === dayKey(thisMon) ? 'This week' : '';
    label.innerHTML = 'Week of ' + esc(fmtDay(viewMonday)) + ' – ' + esc(fmtDay(fri)) +
      (suffix ? '<small>' + suffix + '</small>' : '<small>&nbsp;</small>');

    var wrap = document.getElementById('plan-wrap');
    var st = activeStudent();
    setForLine('for-plan', 'Planning for');
    var note = document.getElementById('plan-note');
    if (!st) {
      wrap.innerHTML = noStudentHTML('plan the week');
      note.value = '';
      note.disabled = true;
      renderSubjects();
      return;
    }
    note.disabled = false;
    note.value = data.planNotes[planNoteKey(st.id)] || '';
    setTimeout(function () { autoGrow(note); }, 0);

    if (!activeSubjects().length) {
      wrap.innerHTML = '<div class="empty-state"><svg aria-hidden="true"><use href="#i-plus"/></svg><p>No subjects in the list right now. Add a subject below — or restore an archived one — to plan this week.</p></div>';
      renderSubjects();
      /* The print sheet must already reflect the archiving —
         archived lessons still print (HS-QA-02). */
      buildPrintSheets();
      return;
    }
    var out = '<div class="plan-scroll-wrap"><div class="plan-scroll"><table class="plan-grid"><thead><tr><th class="subj">Subject</th>';
    for (var d = 0; d < 5; d++) {
      out += '<th>' + DAYS[d] + '<small>' + esc(fmtDay(addDays(viewMonday, d))) + '</small></th>';
    }
    out += '</tr></thead><tbody>';
    activeSubjects().forEach(function (sub) {
      var cue = subjectCue(sub.name);
      out += '<tr><th class="subj" style="--cue:' + cue.color + '">' +
        '<span class="subj-cue" style="color:' + cue.color + ';background:' + cue.color + '1f">' +
        '<svg aria-hidden="true"><use href="#' + cue.icon + '"/></svg></span>' +
        '<span class="subj-name">' + esc(sub.name) + '</span></th>';
      for (var c = 0; c < 5; c++) {
        out += '<td><textarea class="autogrow" rows="1" data-plan="' + esc(planKey(st.id, sub.id, c)) + '" aria-label="' + esc(sub.name + ' ' + DAYS[c]) + '">' +
          esc(data.planCells[planKey(st.id, sub.id, c)] || '') + '</textarea></td>';
      }
      out += '</tr>';
    });
    out += '</tbody></table></div></div>' +
      '<p class="scroll-hint" aria-hidden="true">Swipe the grid sideways for Thu&ndash;Fri &rarr;</p>';
    wrap.innerHTML = out;
    /* Scroll-cue honesty (APP-QA-V1 Check 6): the right-edge fade
       and the swipe hint appear ONLY while the grid actually
       overflows, and the fade lifts at the scrolled end. */
    var scroller = wrap.querySelector('.plan-scroll');
    var scrollWrap = wrap.querySelector('.plan-scroll-wrap');
    planFadeSync = function () {
      if (!scroller || !scrollWrap || !scroller.isConnected) return;
      var can = scroller.scrollWidth > scroller.clientWidth + 1;
      var atEnd = !can || scroller.scrollLeft >= scroller.scrollWidth - scroller.clientWidth - 1;
      scrollWrap.classList.toggle('can-scroll', can);
      scrollWrap.classList.toggle('at-end', atEnd);
      wrap.classList.toggle('grid-fits', !can || atEnd);
    };
    if (scroller) scroller.addEventListener('scroll', planFadeSync, { passive: true });
    planFadeSync();
    setTimeout(planFadeSync, 60);
    wrap.querySelectorAll('[data-plan]').forEach(function (ta) {
      ta.addEventListener('input', function () {
        data.planCells[ta.getAttribute('data-plan')] = ta.value;
        save();
        autoGrow(ta);
      });
      setTimeout(function () { autoGrow(ta); }, 0);
    });
    /* Keep the print sheets in step with the visible week and the
       subject lifecycle — week navigation and archive/restore land
       here without a full renderAll, and the plan sheet is
       week-specific (HS-QA-02). */
    buildPrintSheets();
    renderSubjects();
  }

  document.getElementById('plan-note').addEventListener('input', function () {
    var st = activeStudent();
    if (!st) return;
    data.planNotes[planNoteKey(st.id)] = this.value;
    save();
    autoGrow(this);
  });
  document.getElementById('btn-prev-week').addEventListener('click', function () { viewMonday = addDays(viewMonday, -7); renderPlan(); });
  document.getElementById('btn-next-week').addEventListener('click', function () { viewMonday = addDays(viewMonday, 7); renderPlan(); });
  document.getElementById('btn-this-week').addEventListener('click', function () { viewMonday = mondayOf(todayStart()); renderPlan(); });

  /* ---------- subjects ---------- */
  function renderSubjects() {
    var box = document.getElementById('subject-chips');
    box.innerHTML = '';
    data.subjects.forEach(function (sub) {
      var chip = document.createElement('span');
      chip.className = 'chip' + (sub.archived ? ' archived' : '');
      var name = document.createElement('span');
      name.textContent = sub.name + (sub.archived ? ' (archived)' : '');
      var btn = document.createElement('button');
      btn.type = 'button';
      if (sub.archived) {
        btn.className = 'btn-restore';
        btn.textContent = 'Restore';
        btn.setAttribute('aria-label', 'Restore subject ' + sub.name);
        btn.addEventListener('click', function () {
          sub.archived = false;
          save();
          renderPlan();
        });
      } else {
        btn.textContent = '\u00d7';
        btn.setAttribute('aria-label', 'Archive subject ' + sub.name);
        btn.setAttribute('title', 'Archive — past lessons stay in your records and printouts');
        btn.addEventListener('click', function () {
          /* Archive, never delete: the subject keeps its id and
             its lesson history (HS-QA-02). */
          sub.archived = true;
          save();
          renderPlan();
        });
      }
      chip.appendChild(name);
      chip.appendChild(btn);
      box.appendChild(chip);
    });
  }
  function addSubject() {
    var inp = document.getElementById('in-new-subject');
    var name = inp.value.trim();
    if (!name) return;
    var existing = subjectByName(name);
    if (existing) {
      /* Same name as an archived subject: restore THAT entry with
         its original id, so its past lessons reconnect. Same name
         as an active subject: no duplicate — ids stay unique. */
      if (existing.archived) existing.archived = false;
    } else {
      data.subjects.push({ id: uid('sub'), name: name, archived: false });
    }
    inp.value = '';
    save();
    renderPlan();
  }
  document.getElementById('btn-add-subject').addEventListener('click', addSubject);
  document.getElementById('in-new-subject').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); addSubject(); }
  });

  /* ---------- attendance ---------- */
  function attFor(studentId) {
    if (!data.attendance[studentId]) data.attendance[studentId] = {};
    return data.attendance[studentId];
  }
  function attTotals(studentId, prefix) {
    var days = data.attendance[studentId] || {};
    var t = { p: 0, h: 0, a: 0 };
    Object.keys(days).forEach(function (k) {
      if (prefix && k.indexOf(prefix) !== 0) return;
      if (days[k] === 'P') t.p++;
      else if (days[k] === 'H') t.h++;
      else if (days[k] === 'A') t.a++;
    });
    t.schoolDays = t.p + t.h * 0.5;
    return t;
  }

  /* ---------- school-year range ----------
     "Year" totals follow the CONFIGURED school year, never the
     calendar year (Albert HS-QA on 24313a93: a 2026-27 summary was
     dropping December entries because totals stopped at Dec 31).
     Definition: school year "2026-27" runs Aug 1, 2026 through
     Jul 31, 2027. The start year is the first 4-digit year in the
     configured label; if the label has none, use the school year
     containing today (Aug-Jul). The explicit range is shown
     wherever totals appear — UI chip and printed summary alike. */
  function fmtDayYear(d) {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function schoolYearRange() {
    var m = /(\d{4})/.exec(data.family.year || '');
    var startYear = m ? parseInt(m[1], 10) : NaN;
    if (!(startYear >= 1900 && startYear <= 2100)) {
      var n = new Date();
      startYear = n.getMonth() >= 7 ? n.getFullYear() : n.getFullYear() - 1;
    }
    var start = new Date(startYear, 7, 1);      // Aug 1 of the start year
    var end = new Date(startYear + 1, 6, 31);   // Jul 31 of the next year
    var label = (data.family.year || '').trim() ||
      (startYear + '\u2013' + String(startYear + 1).slice(2));
    return { startKey: dayKey(start), endKey: dayKey(end), label: label,
             text: fmtDayYear(start) + ' \u2013 ' + fmtDayYear(end) };
  }
  function attTotalsInRange(studentId, startKey, endKey) {
    var days = data.attendance[studentId] || {};
    var t = { p: 0, h: 0, a: 0 };
    Object.keys(days).forEach(function (k) {
      if (k < startKey || k > endKey) return; // 'YYYY-MM-DD' sorts chronologically
      if (days[k] === 'P') t.p++;
      else if (days[k] === 'H') t.h++;
      else if (days[k] === 'A') t.a++;
    });
    t.schoolDays = t.p + t.h * 0.5;
    return t;
  }

  function renderAttendance() {
    var label = document.getElementById('att-month-label');
    var first = new Date(viewYear, viewMonth, 1);
    label.innerHTML = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '<small>Tap a day to mark it</small>';

    var wrap = document.getElementById('att-wrap');
    var totals = document.getElementById('att-totals');
    var st = activeStudent();
    setForLine('for-attendance', 'Attendance for');
    if (!st) {
      wrap.innerHTML = noStudentHTML('mark attendance');
      totals.innerHTML = '';
      return;
    }
    var days = attFor(st.id);
    var startOffset = first.getDay(); // Sunday = 0
    var daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    var todayK = dayKey(new Date());
    var out = '<div class="att-grid">';
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(function (d) {
      out += '<div class="dow">' + d + '</div>';
    });
    for (var b = 0; b < startOffset; b++) out += '<div class="att-day blank"></div>';
    for (var day = 1; day <= daysInMonth; day++) {
      var dk = viewYear + '-' + pad2(viewMonth + 1) + '-' + pad2(day);
      var mark = days[dk] || '';
      out += '<button type="button" class="att-day' + (mark ? ' m-' + mark.toLowerCase() : '') + (dk === todayK ? ' today' : '') +
        '" data-att="' + dk + '" aria-label="' + esc(fmtFull(new Date(viewYear, viewMonth, day))) + (mark ? ', marked ' + mark : '') + '">' +
        '<span class="dnum">' + day + '</span>' + (mark ? '<span class="mark">' + mark + '</span>' : '') + '</button>';
    }
    out += '</div>';
    wrap.innerHTML = out;
    wrap.querySelectorAll('[data-att]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var dk = btn.getAttribute('data-att');
        var cur = days[dk] || '';
        var next = ATT_MARKS[(ATT_MARKS.indexOf(cur) + 1) % ATT_MARKS.length];
        if (next) days[dk] = next; else delete days[dk];
        save();
        renderAttendance();
        /* The re-render replaced the button; return focus to the
           same day cell so a keyboard user can keep cycling marks
           instead of being dropped to BODY after one mark
           (APP-QA-V1 Check 4). Applies to mouse activation too —
           switch-device and screen-reader users rely on it. */
        var nb = wrap.querySelector('[data-att="' + dk + '"]');
        if (nb) nb.focus({ preventScroll: true });
      });
    });

    var mt = attTotals(st.id, viewYear + '-' + pad2(viewMonth + 1));
    var sy = schoolYearRange();
    var yt = attTotalsInRange(st.id, sy.startKey, sy.endKey);
    totals.innerHTML =
      '<span class="tot">This month: <b>' + mt.schoolDays + '</b> school days (' + mt.p + ' full, ' + mt.h + ' half, ' + mt.a + ' absent)</span>' +
      '<span class="tot">School year ' + esc(sy.label) + ' (' + esc(sy.text) + '): <b>' + yt.schoolDays + '</b> school days</span>';
  }
  document.getElementById('btn-prev-month').addEventListener('click', function () {
    viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } renderAttendance();
  });
  document.getElementById('btn-next-month').addEventListener('click', function () {
    viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } renderAttendance();
  });
  document.getElementById('btn-this-month').addEventListener('click', function () {
    var n = new Date(); viewYear = n.getFullYear(); viewMonth = n.getMonth(); renderAttendance();
  });

  /* ---------- grades ---------- */
  function gradeEntries(studentId) {
    return data.grades.filter(function (g) { return g.studentId === studentId; });
  }
  function renderGrades() {
    var box = document.getElementById('list-grades');
    var avgBox = document.getElementById('grade-averages');
    box.innerHTML = '';
    var st = activeStudent();
    setForLine('for-grades', 'Grades for');
    if (!st) {
      box.innerHTML = noStudentHTML('record grades');
      avgBox.innerHTML = '';
      return;
    }
    var rows = gradeEntries(st.id);
    // Averages per subject (simple mean of per-entry percentages)
    var bySubject = {};
    rows.forEach(function (g) {
      var s = parseFloat(g.score), m = parseFloat(g.max);
      if (!isFinite(s) || !isFinite(m) || m <= 0) return;
      var key = g.subject.trim() || 'General';
      if (!bySubject[key]) bySubject[key] = [];
      bySubject[key].push(s / m * 100);
    });
    var names = Object.keys(bySubject);
    avgBox.innerHTML = names.length ? names.map(function (n) {
      var arr = bySubject[n];
      var avg = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
      return '<span class="tot">' + esc(n) + ': <b>' + Math.round(avg * 10) / 10 + '%</b> average (' + arr.length + ')</span>';
    }).join('') : '';

    if (!rows.length) {
      box.innerHTML = '<div class="empty-state"><svg aria-hidden="true"><use href="#i-plus"/></svg><p>No assignments yet for ' + esc(st.name || 'this student') + '. Add the first one below.</p></div>';
      return;
    }
    rows.forEach(function (g) {
      var wrap = document.createElement('div');
      wrap.className = 'row-item';
      var grid = document.createElement('div');
      grid.className = 'grid';
      var fields = [
        { key: 'subject', label: 'Subject', placeholder: 'e.g. Math', list: 'subject-names' },
        { key: 'title', label: 'Assignment', placeholder: 'e.g. Chapter 6 test' },
        { key: 'score', label: 'Score', placeholder: 'e.g. 18', type: 'number' },
        { key: 'max', label: 'Out of', placeholder: 'e.g. 20', type: 'number' }
      ];
      fields.forEach(function (f) {
        var label = document.createElement('label');
        label.className = 'field';
        var span = document.createElement('span');
        span.textContent = f.label;
        var input = document.createElement('input');
        input.type = f.type || 'text';
        if (f.type === 'number') { input.min = '0'; input.step = 'any'; input.inputMode = 'decimal'; }
        if (f.list) input.setAttribute('list', f.list);
        input.value = g[f.key] || '';
        input.placeholder = f.placeholder;
        input.setAttribute('aria-label', f.label);
        input.addEventListener('input', function () {
          g[f.key] = input.value;
          save();
          renderGradeAveragesOnly();
        });
        label.appendChild(span);
        label.appendChild(input);
        grid.appendChild(label);
      });
      wrap.appendChild(grid);
      var s = parseFloat(g.score), m = parseFloat(g.max);
      if (isFinite(s) && isFinite(m) && m > 0) {
        var pct = document.createElement('p');
        pct.className = 'hint';
        pct.style.margin = '0 0 8px';
        pct.textContent = '= ' + (Math.round(s / m * 1000) / 10) + '%';
        wrap.appendChild(pct);
      }
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-remove';
      remove.textContent = 'Remove';
      remove.addEventListener('click', function () {
        wrap.classList.add('leaving');
        setTimeout(function () {
          data.grades = data.grades.filter(function (x) { return x.id !== g.id; });
          save();
          renderGrades();
        }, 200);
      });
      wrap.appendChild(remove);
      box.appendChild(wrap);
    });
    // datalist of subject names for the subject field
    if (!document.getElementById('subject-names')) {
      var dl = document.createElement('datalist');
      dl.id = 'subject-names';
      document.body.appendChild(dl);
    }
    document.getElementById('subject-names').innerHTML =
      activeSubjects().map(function (s) { return '<option value="' + esc(s.name) + '">'; }).join('');
  }
  function renderGradeAveragesOnly() {
    // Cheap refresh of the averages strip without rebuilding inputs
    // (rebuilding on every keystroke would steal focus).
    var st = activeStudent();
    if (!st) return;
    var rows = gradeEntries(st.id);
    var bySubject = {};
    rows.forEach(function (g) {
      var s = parseFloat(g.score), m = parseFloat(g.max);
      if (!isFinite(s) || !isFinite(m) || m <= 0) return;
      var key = g.subject.trim() || 'General';
      if (!bySubject[key]) bySubject[key] = [];
      bySubject[key].push(s / m * 100);
    });
    var names = Object.keys(bySubject);
    document.getElementById('grade-averages').innerHTML = names.length ? names.map(function (n) {
      var arr = bySubject[n];
      var avg = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
      return '<span class="tot">' + esc(n) + ': <b>' + Math.round(avg * 10) / 10 + '%</b> average (' + arr.length + ')</span>';
    }).join('') : '';
  }
  document.getElementById('btn-add-grade').addEventListener('click', function () {
    var st = activeStudent();
    if (!st) { window.alert('Add a student first.'); return; }
    data.grades.push({ id: uid('grd'), studentId: st.id, subject: '', title: '', score: '', max: '' });
    save();
    renderGrades();
    var last = document.querySelector('#list-grades .row-item:last-child input');
    if (last) last.focus();
  });

  /* ---------- records & portfolio ---------- */
  function studentSelect(selectedId) {
    var sel = document.createElement('select');
    sel.setAttribute('aria-label', 'Student');
    data.students.forEach(function (s) {
      var opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name || 'Unnamed student';
      if (s.id === selectedId) opt.selected = true;
      sel.appendChild(opt);
    });
    return sel;
  }

  function renderRecords() {
    renderEntryList('list-portfolio', data.portfolio, [
      { key: 'item', label: 'Work sample / item', placeholder: 'e.g. Narration of the water cycle, with drawing' },
      { key: 'location', label: 'Where filed', placeholder: 'e.g. Blue binder, section 2' }
    ]);
    renderEntryList('list-books', data.books, [
      { key: 'title', label: 'Book', placeholder: 'e.g. Charlotte\u2019s Web' },
      { key: 'status', label: 'Status', type: 'select', options: ['Finished', 'In progress', 'Set aside'] }
    ]);
  }
  function renderEntryList(boxId, rows, fields) {
    var box = document.getElementById(boxId);
    box.innerHTML = '';
    if (!rows.length) {
      box.innerHTML = '<div class="empty-state"><svg aria-hidden="true"><use href="#i-plus"/></svg><p>Nothing recorded yet.</p></div>';
      return;
    }
    rows.forEach(function (row) {
      var wrap = document.createElement('div');
      wrap.className = 'row-item';
      var grid = document.createElement('div');
      grid.className = 'grid';
      var lab = document.createElement('label');
      lab.className = 'field';
      var sp = document.createElement('span');
      sp.textContent = 'Student';
      var sel = studentSelect(row.studentId || (data.students[0] && data.students[0].id) || '');
      sel.addEventListener('change', function () { row.studentId = sel.value; save(); });
      lab.appendChild(sp);
      lab.appendChild(sel);
      grid.appendChild(lab);
      fields.forEach(function (f) {
        var label = document.createElement('label');
        label.className = 'field' + (f.full ? ' full' : '');
        var span = document.createElement('span');
        span.textContent = f.label;
        var input;
        if (f.type === 'select') {
          input = document.createElement('select');
          f.options.forEach(function (o) {
            var opt = document.createElement('option');
            opt.value = o; opt.textContent = o;
            input.appendChild(opt);
          });
          input.value = row[f.key] || f.options[0];
          input.addEventListener('change', function () { row[f.key] = input.value; save(); });
        } else {
          input = document.createElement('textarea');
          input.className = 'autogrow';
          input.rows = 1;
          input.value = row[f.key] || '';
          if (f.placeholder) input.placeholder = f.placeholder;
          input.addEventListener('input', function () { row[f.key] = input.value; save(); autoGrow(input); });
          setTimeout(function () { autoGrow(input); }, 0);
        }
        input.setAttribute('aria-label', f.label);
        label.appendChild(span);
        label.appendChild(input);
        grid.appendChild(label);
      });
      wrap.appendChild(grid);
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-remove';
      remove.textContent = 'Remove';
      remove.addEventListener('click', function () {
        wrap.classList.add('leaving');
        setTimeout(function () {
          var i = rows.indexOf(row);
          if (i >= 0) rows.splice(i, 1);
          save();
          renderRecords();
        }, 200);
      });
      wrap.appendChild(remove);
      box.appendChild(wrap);
    });
  }

  document.getElementById('btn-add-portfolio').addEventListener('click', function () {
    var st = activeStudent();
    if (!st) { window.alert('Add a student first.'); return; }
    data.portfolio.push({ id: uid('por'), studentId: st.id, item: '', location: '' });
    save();
    renderRecords();
  });
  document.getElementById('btn-add-book').addEventListener('click', function () {
    var st = activeStudent();
    if (!st) { window.alert('Add a student first.'); return; }
    data.books.push({ id: uid('bok'), studentId: st.id, title: '', status: 'In progress' });
    save();
    renderRecords();
  });

  /* ---------- requirements checklist ---------- */
  function renderRequirements() {
    var box = document.getElementById('req-list');
    box.innerHTML = '';
    var items = REQ_STARTERS.map(function (text, i) { return { id: 'r-' + i, text: text, custom: false }; })
      .concat(data.reqCustom.map(function (it) { return { id: it.id, text: it.text, custom: true }; }));
    var wrap = document.createElement('div');
    wrap.className = 'check-group';
    items.forEach(function (it) {
      var label = document.createElement('label');
      label.className = 'check-item' + (data.reqChecks[it.id] ? ' done' : '');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!data.reqChecks[it.id];
      cb.addEventListener('change', function () {
        data.reqChecks[it.id] = cb.checked;
        save();
        renderRequirements();
      });
      var span = document.createElement('span');
      span.textContent = it.text;
      label.appendChild(cb);
      label.appendChild(span);
      if (it.custom) {
        var rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'btn-mini-remove';
        rm.textContent = 'Remove';
        rm.addEventListener('click', function (e) {
          e.preventDefault();
          data.reqCustom = data.reqCustom.filter(function (x) { return x.id !== it.id; });
          delete data.reqChecks[it.id];
          save();
          renderRequirements();
        });
        label.appendChild(rm);
      }
      wrap.appendChild(label);
    });
    var addRow = document.createElement('div');
    addRow.className = 'check-add';
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = 'Add your own reminder…';
    inp.setAttribute('aria-label', 'Add your own requirement reminder');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Add';
    function addItem() {
      var text = inp.value.trim();
      if (!text) return;
      data.reqCustom.push({ id: uid('req'), text: text });
      save();
      renderRequirements();
    }
    btn.addEventListener('click', addItem);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
    addRow.appendChild(inp);
    addRow.appendChild(btn);
    wrap.appendChild(addRow);
    box.appendChild(wrap);
  }

  /* ---------- nonempty guard ----------
     Same lesson as the other apps: a record counts as NONEMPTY if
     anything at all has been entered — one student field, one plan
     cell, one attendance mark, one grade, one note. Loading the
     sample over a nonempty record always asks first. */
  function recordHasContent(d) {
    if (d.family && ((d.family.name || '').trim() || (d.family.year || '').trim())) return true;
    var i, keys;
    for (i = 0; i < (d.students || []).length; i++) {
      var s = d.students[i];
      if (['name', 'grade', 'interests', 'goals', 'notes'].some(function (k) { return (s[k] || '').trim(); })) return true;
    }
    keys = Object.keys(d.planCells || {});
    for (i = 0; i < keys.length; i++) if ((d.planCells[keys[i]] || '').trim()) return true;
    keys = Object.keys(d.planNotes || {});
    for (i = 0; i < keys.length; i++) if ((d.planNotes[keys[i]] || '').trim()) return true;
    keys = Object.keys(d.attendance || {});
    for (i = 0; i < keys.length; i++) if (Object.keys(d.attendance[keys[i]] || {}).length) return true;
    var filled = function (rows, ks) {
      return (rows || []).some(function (r) {
        return ks.some(function (k) { return (r[k] || '').trim(); });
      });
    };
    if (filled(d.grades, ['subject', 'title', 'score', 'max'])) return true;
    if (filled(d.portfolio, ['item', 'location'])) return true;
    if (filled(d.books, ['title'])) return true;
    if ((d.recordsNotes || '').trim()) return true;
    if (Object.keys(d.reqChecks || {}).some(function (k) { return d.reqChecks[k]; })) return true;
    if ((d.reqCustom || []).length) return true;
    /* A subject list the user has shaped themselves — a custom
       subject added, a starter archived or dropped — is content
       too: loading the sample must ask before replacing a
       custom-subject-only setup (HS-QA-02). */
    if (subjectsDifferFromFactory(d.subjects)) return true;
    return false;
  }

  function renderAll() {
    bindScalars();
    renderStudents();
    renderAllTabs();
    renderPlan();
    renderAttendance();
    renderGrades();
    renderRecords();
    renderRequirements();
    buildPrintSheets();
  }

  /* ---------- sample / clear ---------- */
  function sampleData() {
    var d = emptyData();
    d.family = { name: 'The Sample Family', year: '2026\u201327' };
    var maya = { id: uid('stu'), name: 'Maya (sample)', grade: 'Grade 4', interests: 'Birds, drawing, anything with a map.', goals: 'Two-digit multiplication without finger counting.', notes: 'Short morning lessons work best; keep a sketchbook nearby.' };
    var jonah = { id: uid('stu'), name: 'Jonah (sample)', grade: 'Grade 7', interests: 'Astronomy and building things.', goals: 'Write a full page without stopping.', notes: 'Checks his own work when given the answer key afterwards.' };
    d.students = [maya, jonah];
    var mon = dayKey(mondayOf(todayStart()));
    function cell(sid, subjIdx, day, text) {
      d.planCells[sid + '|' + mon + '|' + d.subjects[subjIdx].id + '|' + day] = text;
    }
    cell(maya.id, 0, 0, 'Times tables game, then worksheet 12');
    cell(maya.id, 0, 2, 'Word problems with counters');
    cell(maya.id, 2, 1, 'Read chapter 4 aloud together');
    cell(maya.id, 4, 3, 'Leaf hunt — sort and label the collection');
    cell(jonah.id, 0, 0, 'Pre-algebra ch. 3, problems 1\u201310');
    cell(jonah.id, 5, 4, 'Timeline work: early explorers');
    d.planNotes[maya.id + '|' + mon] = 'Pick up the field guide at the library on Tuesday.';
    var att = {};
    var thisMon = mondayOf(todayStart());
    for (var i = 0; i < 4; i++) att[dayKey(addDays(thisMon, i))] = 'P';
    att[dayKey(addDays(thisMon, 4))] = 'H';
    d.attendance[maya.id] = att;
    d.attendance[jonah.id] = { };
    Object.keys(att).forEach(function (k) { d.attendance[jonah.id][k] = att[k]; });
    d.grades = [
      { id: uid('grd'), studentId: maya.id, subject: 'Math', title: 'Chapter 5 quiz (sample)', score: '17', max: '20' },
      { id: uid('grd'), studentId: maya.id, subject: 'Math', title: 'Word problems (sample)', score: '9', max: '10' },
      { id: uid('grd'), studentId: jonah.id, subject: 'Science', title: 'Moon phases lab (sample)', score: '23', max: '25' }
    ];
    d.portfolio = [
      { id: uid('por'), studentId: maya.id, item: 'Narration of the water cycle, with drawing (sample)', location: 'Blue binder, section 2' }
    ];
    d.books = [
      { id: uid('bok'), studentId: maya.id, title: 'Charlotte\u2019s Web (sample)', status: 'Finished' },
      { id: uid('bok'), studentId: jonah.id, title: 'The Hobbit (sample)', status: 'In progress' }
    ];
    d.recordsNotes = 'Nature walk at the reservoir — identified three new birds. (Sample note)';
    d.reqChecks = { 'r-1': true, 'r-2': true };
    return d;
  }

  document.getElementById('btn-sample').addEventListener('click', function () {
    if (recordHasContent(data) && !window.confirm('Load the sample family? It will replace everything currently in the app, including your students, plans, attendance, and records.')) return;
    data = normalize(sampleData());
    activeStudentId = data.students.length ? data.students[0].id : '';
    viewMonday = mondayOf(todayStart());
    var n = new Date(); viewYear = n.getFullYear(); viewMonth = n.getMonth();
    renderAll();
    save();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('btn-clear').addEventListener('click', function () {
    if (!window.confirm('Clear everything? This removes all saved information from this device and cannot be undone.')) return;
    data = emptyData();
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    activeStudentId = '';
    viewMonday = mondayOf(todayStart());
    var n = new Date(); viewYear = n.getFullYear(); viewMonth = n.getMonth();
    renderAll();
    save();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ---------- backup / restore ----------
     Envelope format: { app, version, exported, data }.
     Restore is VALIDATE-FIRST (the cross-app QA rule from day
     one for this app): the file must parse, belong to THIS
     product, carry a supported format version, a valid export
     date, and a complete, correctly typed record BEFORE the
     replace confirmation is even offered. Every rejection leaves
     the current record completely untouched. */
  var BACKUP_PRODUCT = 'homeschool-planner';
  var BACKUP_VERSION = 1;
  var PRODUCT_NAMES = { 'homeschool-planner': 'Homeschool Planner', 'pregnancy-weekbook': 'Pregnancy Weekbook', 'caregiver-handoff': 'Caregiver Handoff' };

  document.getElementById('btn-backup').addEventListener('click', function () {
    var payload = { app: BACKUP_PRODUCT, version: BACKUP_VERSION, exported: new Date().toISOString(), data: data };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'homeschool-planner-backup-' + dayKey(new Date()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  });

  /* The record is complete only if every data group is present and
     every value is correctly typed. */
  function validateRecordShape(d) {
    if (!isPlainObj(d)) return false;
    if (!isPlainObj(d.family) || typeof d.family.name !== 'string' || typeof d.family.year !== 'string') return false;
    if (!Array.isArray(d.students) || !d.students.every(function (s) {
      return isPlainObj(s) && typeof s.id === 'string' &&
        ['name', 'grade', 'interests', 'goals', 'notes'].every(function (k) { return typeof s[k] === 'string'; });
    })) return false;
    /* Subjects may legitimately be an EMPTY list (every subject
       archived away is still entries; a fully emptied list is a
       valid saved state too) — length is not part of validity.
       Each entry needs a string id and name; the archived flag,
       when present, must be a boolean (HS-QA-02). */
    if (!Array.isArray(d.subjects) || !d.subjects.every(function (s) {
      return isPlainObj(s) && typeof s.id === 'string' && typeof s.name === 'string' &&
        (s.archived === undefined || typeof s.archived === 'boolean');
    })) return false;
    var strMap = function (m) {
      return isPlainObj(m) && Object.keys(m).every(function (k) { return typeof m[k] === 'string'; });
    };
    if (!strMap(d.planCells) || !strMap(d.planNotes)) return false;
    if (!isPlainObj(d.attendance) || !Object.keys(d.attendance).every(function (sid) {
      var days = d.attendance[sid];
      return isPlainObj(days) && Object.keys(days).every(function (k) { return ATT_MARKS.indexOf(days[k]) > 0; });
    })) return false;
    if (!Array.isArray(d.grades) || !d.grades.every(function (g) {
      return isPlainObj(g) && ['id', 'studentId', 'subject', 'title', 'score', 'max'].every(function (k) { return typeof g[k] === 'string'; });
    })) return false;
    if (!Array.isArray(d.portfolio) || !d.portfolio.every(function (p) {
      return isPlainObj(p) && ['id', 'studentId', 'item', 'location'].every(function (k) { return typeof p[k] === 'string'; });
    })) return false;
    if (!Array.isArray(d.books) || !d.books.every(function (b) {
      return isPlainObj(b) && ['id', 'studentId', 'title', 'status'].every(function (k) { return typeof b[k] === 'string'; });
    })) return false;
    if (typeof d.recordsNotes !== 'string') return false;
    if (!isPlainObj(d.reqChecks) || !Object.keys(d.reqChecks).every(function (k) { return typeof d.reqChecks[k] === 'boolean'; })) return false;
    if (!Array.isArray(d.reqCustom) || !d.reqCustom.every(function (it) {
      return isPlainObj(it) && typeof it.id === 'string' && typeof it.text === 'string';
    })) return false;
    return true;
  }

  /* Returns { ok: true, data, exported } or { ok: false, message }.
     Checks run in order: envelope, product, version, date, record. */
  function validateBackup(parsed) {
    function fail(message) { return { ok: false, message: message }; }
    if (!isPlainObj(parsed) || typeof parsed.app !== 'string' || !parsed.app) {
      return fail('That file does not look like a Homeschool Planner backup. Nothing was changed.');
    }
    if (parsed.app !== BACKUP_PRODUCT) {
      var whose = PRODUCT_NAMES[parsed.app];
      return fail(whose
        ? 'That backup belongs to ' + whose + ', a different app, so it cannot be restored here. Nothing was changed.'
        : 'That backup belongs to a different app, so it cannot be restored here. Nothing was changed.');
    }
    if (typeof parsed.version !== 'number' || !isFinite(parsed.version)) {
      return fail('That backup is missing its format version, so it cannot be checked safely. Nothing was changed.');
    }
    if (parsed.version !== BACKUP_VERSION) {
      return fail(parsed.version > BACKUP_VERSION
        ? 'That backup was made with backup format ' + parsed.version + ', which is newer than this app understands (format ' + BACKUP_VERSION + '). Update the app and try again. Nothing was changed.'
        : 'That backup uses backup format ' + parsed.version + ', which this app does not support (format ' + BACKUP_VERSION + '). Nothing was changed.');
    }
    if (typeof parsed.exported !== 'string' || isNaN(new Date(parsed.exported).getTime())) {
      return fail('That backup is missing its export date, so it cannot be checked safely. Nothing was changed.');
    }
    if (!isPlainObj(parsed.data) || !validateRecordShape(parsed.data)) {
      return fail('That backup is incomplete or damaged — part of the record is missing or in the wrong form. Nothing was changed.');
    }
    return { ok: true, data: parsed.data, exported: parsed.exported };
  }

  var fileInput = document.getElementById('file-restore');
  document.getElementById('btn-restore').addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    file.text().then(function (text) {
      var parsed;
      try { parsed = JSON.parse(text); } catch (e) {
        window.alert('That file could not be read as a backup — it may be damaged or in the wrong format. Nothing was changed.');
        return;
      }
      var verdict = validateBackup(parsed);
      if (!verdict.ok) {
        window.alert(verdict.message);
        return;
      }
      /* Validation passed — only now may replacement be offered. */
      var when = new Date(verdict.exported).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      if (!window.confirm('Restore the backup from ' + when + '? This replaces EVERYTHING currently in the app — the records you have now will be gone.')) return;
      data = normalize(verdict.data);
      activeStudentId = data.students.length ? data.students[0].id : '';
      renderAll();
      save();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch(function () {
      window.alert('That file could not be read. Nothing was changed.');
    });
  });

  /* ---------- print sheets ---------- */
  var PS_MARK =
    '<svg class="ps-mark" viewBox="0 0 48 48" aria-hidden="true">' +
    '<path d="M24 13.2C21.3 10.6 17.6 9.4 12.6 9.8v25.4c5-.4 8.7.8 11.4 3.4 2.7-2.6 6.4-3.8 11.4-3.4V9.8c-5-.4-8.7.8-11.4 3.4z" fill="#1d5c44"/>' +
    '<path d="M24 13.2v25.4" fill="none" stroke="#123c2d" stroke-width="1.6"/>' +
    '<path d="M14.8 39.6Q24 43.8 33.2 39.6" fill="none" stroke="#d9a45b" stroke-width="2.4" stroke-linecap="round"/>' +
    '<circle cx="24" cy="5.4" r="2.4" fill="#d9a45b"/></svg>';

  function kv(label, value) {
    if (!value) return '';
    return '<div class="kv"><b>' + esc(label) + '</b><span>' + esc(value) + '</span></div>';
  }
  function table(headers, rows) {
    if (!rows.length) return '';
    var out = '<table><thead><tr>';
    headers.forEach(function (h) { out += '<th>' + esc(h) + '</th>'; });
    out += '</tr></thead><tbody>';
    rows.forEach(function (cells) {
      out += '<tr>';
      cells.forEach(function (c) { out += '<td>' + esc(c || '') + '</td>'; });
      out += '</tr>';
    });
    return out + '</tbody></table>';
  }
  function psSec(title, inner, cls) {
    return '<section class="ps-sec' + (cls ? ' ' + cls : '') + '"><h2>' + esc(title) + '</h2>' + inner + '</section>';
  }
  function psHead(subtitle, forLine) {
    var printed = fmtFull(new Date());
    return '<div class="ps-head"><div class="ps-brand">' + PS_MARK + '<div><h1>Homeschool Planner</h1>' +
      '<p class="ps-meta">' + esc(subtitle) + ' &middot; Printed ' + esc(printed) + '</p></div></div>' +
      '<div class="for">' + (data.family.name ? esc(data.family.name) + '<b>' + esc(data.family.year || '') + '</b>' : '') + '</div></div>' +
      '<div class="ps-goldrule"></div>' + (forLine || '');
  }
  function psFoot() {
    return '<div class="ps-foot"><span class="ps-foot-brand">' + PS_MARK + 'Homeschool Planner</span>' +
      '<span>Printed ' + esc(fmtFull(new Date())) + ' &middot; A recordkeeping tool — not proof of local compliance.</span></div>';
  }

  function planSheetHTML() {
    var st = activeStudent();
    var out = psHead('Weekly lesson plan');
    if (!st) {
      out += psSec('Weekly Plan', '<p class="empty">No students recorded yet.</p>');
      return out + psFoot();
    }
    var wk = dayKey(viewMonday);
    var inner = '<p class="bigline">' + esc(st.name || 'Student') + (st.grade ? ' &middot; ' + esc(st.grade) : '') +
      ' &middot; Week of ' + esc(fmtDay(viewMonday)) + ' – ' + esc(fmtDay(addDays(viewMonday, 4))) + '</p>';
    /* Rows come from the FULL subject list, archived included:
       archiving never deletes, so an archived subject's lessons
       for this week still print — labeled as archived — instead
       of vanishing (HS-QA-02). The filter below keeps the sheet
       to subjects that actually hold lessons this week. */
    var rows = data.subjects.map(function (sub) {
      var cells = [sub.archived ? sub.name + ' (archived)' : sub.name];
      for (var c = 0; c < 5; c++) cells.push(data.planCells[st.id + '|' + wk + '|' + sub.id + '|' + c] || '');
      return cells;
    }).filter(function (r) {
      return r.slice(1).some(function (x) { return x.trim(); });
    });
    inner += rows.length
      ? table(['Subject'].concat(DAYS.map(function (d, i) { return d + ' ' + fmtDay(addDays(viewMonday, i)); })), rows)
      : '<p class="empty">Nothing planned for this week yet.</p>';
    var note = data.planNotes[st.id + '|' + wk];
    if (note && note.trim()) inner += kv('Materials / progress', note);
    out += psSec('The Week', inner, 'flow');
    return out + psFoot();
  }

  function recordsSheetHTML() {
    var out = psHead('Attendance & records summary');
    if (!data.students.length) {
      out += psSec('Records', '<p class="empty">No students recorded yet.</p>');
      return out + psFoot();
    }
    /* Attendance is totaled over the configured school year
       (explicit range below); grades, portfolio, books, checklist,
       and notes carry no dates, so their scope is labeled "all
       entries" — the sheet states both scopes up front. */
    var sy = schoolYearRange();
    out += '<p class="ps-meta" style="margin: 0 0 5pt">Attendance totals cover the school year ' +
      esc(sy.label) + ': ' + esc(sy.text) + '. Grades, portfolio, reading log, checklist, and notes include all entries on file.</p>';
    var attRows = data.students.map(function (s) {
      var t = attTotalsInRange(s.id, sy.startKey, sy.endKey);
      return [s.name || 'Unnamed', s.grade, String(t.p), String(t.h), String(t.a), String(t.schoolDays)];
    });
    out += psSec('Attendance — school year ' + sy.label + ' totals (' + sy.text + ')', table(['Student', 'Level', 'Full days', 'Half days', 'Absent', 'School days'], attRows));

    data.students.forEach(function (s) {
      var rows = gradeEntries(s.id).map(function (g) {
        var sc = parseFloat(g.score), mx = parseFloat(g.max);
        var pct = isFinite(sc) && isFinite(mx) && mx > 0 ? (Math.round(sc / mx * 1000) / 10) + '%' : '';
        return [g.subject, g.title, g.score + (g.max ? ' / ' + g.max : ''), pct];
      });
      if (rows.length) out += psSec('Grades — ' + (s.name || 'Student') + ' (all entries)', table(['Subject', 'Assignment', 'Score', 'Percent'], rows), 'flow');
    });

    if (data.portfolio.length) {
      out += psSec('Portfolio & Work Samples (all entries)', table(['Student', 'Item', 'Where filed'],
        data.portfolio.map(function (p) { return [studentName(p.studentId), p.item, p.location]; })), 'flow');
    }
    if (data.books.length) {
      out += psSec('Reading Log (all entries)', table(['Student', 'Book', 'Status'],
        data.books.map(function (b) { return [studentName(b.studentId), b.title, b.status]; })), 'flow');
    }
    var reqItems = REQ_STARTERS.map(function (text, i) { return { id: 'r-' + i, text: text }; })
      .concat(data.reqCustom);
    var reqInner = reqItems.map(function (it) {
      return kv(data.reqChecks[it.id] ? '\u2713 Done' : '\u2014 Open', it.text);
    }).join('');
    out += psSec('Our Requirements Checklist (personal checklist, not legal advice — all items)', reqInner || '<p class="empty">No items.</p>');
    if ((data.recordsNotes || '').trim()) {
      out += psSec('Records Notes (all entries)', '<p>' + esc(data.recordsNotes) + '</p>');
    }
    return out + psFoot();
  }

  function buildPrintSheets() {
    document.getElementById('print-plan').innerHTML = planSheetHTML();
    document.getElementById('print-records').innerHTML = recordsSheetHTML();
  }
  document.getElementById('btn-print-plan').addEventListener('click', function () {
    document.body.setAttribute('data-print', 'plan');
    buildPrintSheets();
    window.print();
  });
  document.getElementById('btn-print-records').addEventListener('click', function () {
    document.body.setAttribute('data-print', 'records');
    buildPrintSheets();
    window.print();
  });
  document.body.setAttribute('data-print', 'plan');
  window.addEventListener('beforeprint', buildPrintSheets);

  /* ---------- init ---------- */
  renderAll();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* offline support unavailable; app still runs */ });
    });
  }
})();
