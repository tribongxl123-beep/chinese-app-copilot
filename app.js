(function () {
  "use strict";

  const LEGACY_STORAGE_KEY = "taiwan-chinese-study-v1";
  const APP_STORAGE_KEY = LEGACY_STORAGE_KEY + ":" + new URL(".", window.location.href).pathname;
  const BACKUP_FORMAT = "taiwan-chinese-study-backup";
  const curriculum = window.CURRICULUM_DATA;
  const appView = document.getElementById("app-view");
  const toast = document.getElementById("toast");
  const storageNotice = document.getElementById("storage-notice");
  const pageNames = {
    home: "Tổng quan",
    study: "Luyện tập",
    exercises: "Ứng dụng từ",
    cards: "Flashcard",
    dictionary: "Từ điển",
    bonus: "Từ vựng SPIL",
    progress: "Tiến độ"
  };
  const todayKey = localDateKey(new Date());
  let storageWarning = "";
  let toastTimer;
  let audioContext = null;
  let activeSpeechAudio = null;
  let speechAudioWarningShown = false;
  let speechVoiceWarningShown = false;
  let deferredInstallPrompt = null;
  let state = loadState();
  const ui = {
    view: "home",
    activeChapter: state.unlockedThrough,
    exerciseChapter: state.unlockedThrough,
    exerciseIndex: 0,
    exerciseAnswer: null,
    exerciseChoiceOrder: [],
    quizItemId: null,
    quizOptions: [],
    answer: null,
    sessionSeen: [],
    reviewing: false,
    flashChapter: state.unlockedThrough,
    flashIndex: 0,
    flashRevealed: false,
    search: ""
  };

  if (!curriculum || !Array.isArray(curriculum.chapters) || curriculum.chapters.length === 0) {
    appView.innerHTML = '<div class="empty-state">Không tải được dữ liệu giáo trình. Hãy kiểm tra file data.js nằm cạnh index.html.</div>';
    return;
  }

  if (state.dailyDate !== todayKey) {
    state.dailyDate = todayKey;
    state.dailyItems = [];
    saveState();
  }

  function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }

  function initialState() {
    return {
      version: 1,
      progress: {},
      unlockedThrough: 0,
      xp: 0,
      streak: 0,
      soundEnabled: true,
      lastStudyDate: "",
      dailyGoal: 15,
      dailyDate: todayKey,
      dailyItems: []
    };
  }

  function loadState() {
    try {
      const currentRaw = localStorage.getItem(APP_STORAGE_KEY);
      const raw = currentRaw || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return initialState();
      const saved = JSON.parse(raw);
      if (!saved || saved.version !== 1 || typeof saved.progress !== "object" || !saved.progress) {
        throw new Error("Dữ liệu tiến độ không đúng phiên bản.");
      }
      const fresh = Object.assign(initialState(), saved);
      if (!currentRaw) {
        try {
          localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(fresh));
        } catch (error) {
          console.error("Không thể chuyển tiến độ sang vùng lưu riêng của ứng dụng:", error);
          storageWarning = "Chưa thể tạo vùng lưu riêng cho ứng dụng; hãy kiểm tra dung lượng lưu trữ của trình duyệt.";
        }
      }
      fresh.unlockedThrough = Math.max(0, Math.min(curriculum.chapters.length - 1, Number(fresh.unlockedThrough) || 0));
      fresh.xp = Math.max(0, Number(fresh.xp) || 0);
      fresh.streak = Math.max(0, Number(fresh.streak) || 0);
      fresh.soundEnabled = fresh.soundEnabled !== false;
      fresh.dailyGoal = Math.max(1, Math.min(100, Number(fresh.dailyGoal) || 15));
      fresh.dailyItems = Array.isArray(fresh.dailyItems) ? fresh.dailyItems : [];
      return fresh;
    } catch (error) {
      console.error("Không thể đọc tiến độ đã lưu:", error);
      storageWarning = "Không đọc được tiến độ đã lưu; ứng dụng sẽ bắt đầu một lượt mới. Dữ liệu cũ vẫn còn trong trình duyệt.";
      return initialState();
    }
  }
  function saveState() {
    try {
      localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(state));
      storageWarning = "";
      renderStorageNotice();
      return true;
    } catch (error) {
      console.error("Không thể lưu tiến độ:", error);
      storageWarning = "Trình duyệt không thể lưu tiến độ. Hãy bật quyền lưu dữ liệu cho trang này.";
      renderStorageNotice();
      return false;
    }
  }

  function knownProgressIds() {
    return new Set(curriculum.chapters.reduce(function (ids, chapter) {
      return ids.concat(chapterItems(chapter).map(function (item) { return item.id; }));
    }, []));
  }

  function isDateKey(value, allowEmpty) {
    if (allowEmpty && value === "") return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parts = value.split("-").map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.getFullYear() === parts[0] && date.getMonth() === parts[1] - 1 && date.getDate() === parts[2];
  }

  function validateBackup(backup) {
    if (!backup || backup.format !== BACKUP_FORMAT || backup.backupVersion !== 1 || !backup.state) {
      throw new Error("File không phải bản sao lưu hợp lệ của ứng dụng.");
    }
    const saved = backup.state;
    if (saved.version !== 1 || !saved.progress || typeof saved.progress !== "object" ||
        Array.isArray(saved.progress) || !Number.isInteger(saved.unlockedThrough) ||
        saved.unlockedThrough < 0 || saved.unlockedThrough >= curriculum.chapters.length ||
        !Number.isInteger(saved.xp) || saved.xp < 0 || !Number.isInteger(saved.streak) ||
        saved.streak < 0 || typeof saved.soundEnabled !== "boolean" ||
        !Number.isInteger(saved.dailyGoal) || saved.dailyGoal < 1 || saved.dailyGoal > 100 ||
        !isDateKey(saved.lastStudyDate, true) || !isDateKey(saved.dailyDate, false) ||
        !Array.isArray(saved.dailyItems)) {
      throw new Error("Dữ liệu tiến độ trong file không đầy đủ hoặc không đúng định dạng.");
    }

    const knownIds = knownProgressIds();
    const progress = Object.create(null);
    Object.keys(saved.progress).forEach(function (id) {
      const item = saved.progress[id];
      if (!knownIds.has(id)) return;
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          !Number.isInteger(item.streak) || item.streak < 0 || typeof item.mastered !== "boolean" ||
          !Number.isFinite(item.dueAt) || item.dueAt < 0 ||
          !Number.isInteger(item.repetitions) || item.repetitions < 0 ||
          (item.ease !== undefined && (typeof item.ease !== "number" || !Number.isFinite(item.ease) || item.ease < 1.3)) ||
          (item.interval !== undefined && (!Number.isInteger(item.interval) || item.interval < 0))) {
        throw new Error("Một mục tiến độ trong file sao lưu không hợp lệ.");
      }
      progress[id] = {
        streak: item.streak,
        mastered: item.mastered,
        dueAt: item.dueAt,
        repetitions: item.repetitions,
        interval: item.interval === undefined ? 0 : item.interval,
        ease: item.ease === undefined ? 2.5 : item.ease
      };
    });
    knownIds.forEach(function (id) {
      if (!progress[id]) {
        progress[id] = {
          streak: 0,
          mastered: false,
          dueAt: 0,
          repetitions: 0,
          interval: 0,
          ease: 2.5
        };
      }
    });

    const dailyItems = [];
    saved.dailyItems.forEach(function (id) {
      if (typeof id !== "string" || !knownIds.has(id) || dailyItems.indexOf(id) !== -1) {
        return;
      }
      dailyItems.push(id);
    });

    return {
      version: 1,
      progress: progress,
      unlockedThrough: saved.unlockedThrough,
      xp: saved.xp,
      streak: saved.streak,
      soundEnabled: saved.soundEnabled,
      lastStudyDate: saved.lastStudyDate,
      dailyGoal: saved.dailyGoal,
      dailyDate: saved.dailyDate,
      dailyItems: dailyItems
    };
  }

  function exportBackup() {
    try {
      const completeProgress = Object.create(null);
      knownProgressIds().forEach(function (id) {
        const item = state.progress[id];
        completeProgress[id] = item ? {
          streak: item.streak,
          mastered: item.mastered,
          dueAt: item.dueAt,
          repetitions: item.repetitions,
          interval: item.interval || 0,
          ease: item.ease || 2.5
        } : {
          streak: 0,
          mastered: false,
          dueAt: 0,
          repetitions: 0,
          interval: 0,
          ease: 2.5
        };
      });
      const backup = {
        format: BACKUP_FORMAT,
        backupVersion: 1,
        exportedAt: new Date().toISOString(),
        state: Object.assign({}, state, { progress: completeProgress })
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "hoa-ngu-tien-do-" + todayKey + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      notify("Đã tải bản sao lưu tiến độ về thiết bị.");
    } catch (error) {
      console.error("Không thể tạo file sao lưu:", error);
      notify("Không thể tạo bản sao lưu. Hãy thử lại trong trình duyệt khác.");
    }
  }

  function restoreDerivedUnlock(importedProgress) {
    let unlocked = 0;
    for (let chapterIndex = 0; chapterIndex < curriculum.chapters.length; chapterIndex += 1) {
      const chapter = curriculum.chapters[chapterIndex];
      const items = chapterItems(chapter);
      const complete = items.length > 0 && items.every(function (item) {
        const progress = importedProgress[item.id];
        return progress && (progress.mastered || progress.streak >= 3);
      });
      if (!complete) break;
      unlocked = chapterIndex;
      if (chapterIndex < curriculum.chapters.length - 1) unlocked = chapterIndex + 1;
    }
    return Math.min(unlocked, curriculum.chapters.length - 1);
  }

  function importBackup(file) {
    if (file.size > 1024 * 1024) {
      notify("File sao lưu lớn hơn giới hạn 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const backup = JSON.parse(String(reader.result || ""));
        const importedState = validateBackup(backup);
        if (!window.confirm("Khôi phục tiến độ từ file này? Tiến độ hiện tại trên thiết bị sẽ được thay thế.")) return;
        if (importedState.dailyDate !== todayKey) {
          importedState.dailyDate = todayKey;
          importedState.dailyItems = [];
        }
        const derivedUnlock = restoreDerivedUnlock(importedState.progress);
        importedState.unlockedThrough = Math.max(importedState.unlockedThrough, derivedUnlock);
        const previousState = state;
        state = importedState;
        if (!saveState()) {
          state = previousState;
          render();
          return;
        }
        ui.activeChapter = state.unlockedThrough;
        ui.flashChapter = state.unlockedThrough;
        ui.exerciseChapter = state.unlockedThrough;
        ui.flashIndex = 0;
        ui.flashRevealed = false;
        ui.quizItemId = null;
        ui.answer = null;
        ui.sessionSeen = [];
        ui.reviewing = false;
        ui.exerciseIndex = 0;
        ui.exerciseAnswer = null;
        prepareExerciseChoices();
        render();
        const restoredCount = Object.keys(importedState.progress).filter(function (id) {
          return importedState.progress[id].mastered;
        }).length;
        notify("Đã khôi phục " + restoredCount + " mục đã thuộc và mở tới " + curriculum.chapters[state.unlockedThrough].code + ".");
      } catch (error) {
        console.error("Không thể khôi phục file sao lưu:", error);
        notify("Không thể khôi phục: " + error.message);
      }
    };
    reader.onerror = function () {
      console.error("Không thể đọc file sao lưu:", reader.error);
      notify("Không đọc được file sao lưu. Hãy thử chọn lại file.");
    };
    try {
      reader.readAsText(file);
    } catch (error) {
      console.error("Không thể bắt đầu đọc file sao lưu:", error);
      notify("Không thể mở file sao lưu. Hãy thử chọn lại file.");
    }
  }

  function renderStorageNotice() {
    storageNotice.textContent = storageWarning;
    storageNotice.hidden = !storageWarning;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function chapterItems(chapter) {
    const chars = (chapter.chars || []).map(function (item, index) {
      return {
        id: "c" + chapter.id + "_char_" + index,
        hanzi: item.hanzi,
        pinyin: item.pinyin,
        vi: item.vi,
        kind: "Ký tự",
        example: null
      };
    });
    const vocab = (chapter.vocab || []).map(function (item) {
      return {
        id: item.id,
        hanzi: item.hanzi,
        pinyin: item.pinyin,
        vi: item.vi,
        en: item.en,
        kind: "Từ vựng",
        example: item.example || null
      };
    });
    return chars.concat(vocab);
  }

  function itemProgress(item) {
    return state.progress[item.id] || { streak: 0, mastered: false, dueAt: 0, repetitions: 0, interval: 0, ease: 2.5 };
  }

  function dueReviewCount() {
    const now = Date.now();
    return curriculum.chapters.reduce(function (total, chapter) {
      return total + chapterItems(chapter).filter(function (item) {
        const progress = itemProgress(item);
        return progress.mastered && progress.dueAt > 0 && progress.dueAt <= now;
      }).length;
    }, 0);
  }

  function chapterStats(chapter) {
    const items = chapterItems(chapter);
    const mastered = items.filter(function (item) { return itemProgress(item).mastered; }).length;
    const progressPoints = items.reduce(function (total, item) {
      return total + Math.min(itemProgress(item).streak, 3);
    }, 0);
    const complete = items.length > 0 && mastered === items.length;
    const percent = items.length ? Math.min(complete ? 100 : 99, Math.floor(progressPoints / (items.length * 3) * 100)) : 0;
    return { total: items.length, mastered: mastered, percent: percent, complete: complete };
  }

  function allStats() {
    return curriculum.chapters.reduce(function (total, chapter) {
      const stats = chapterStats(chapter);
      total.total += stats.total;
      total.mastered += stats.mastered;
      return total;
    }, { total: 0, mastered: 0 });
  }

  function unlockedChapter() {
    return curriculum.chapters[Math.min(state.unlockedThrough, curriculum.chapters.length - 1)];
  }

  function maybeUnlockNext(chapter) {
    if (chapter.id === state.unlockedThrough && chapterStats(chapter).complete &&
        state.unlockedThrough < curriculum.chapters.length - 1) {
      state.unlockedThrough += 1;
      notify("Hoàn thành " + chapter.code + " 100%! " + curriculum.chapters[state.unlockedThrough].code + " đã mở khóa.");
    }
  }

  function formatDate(date) {
    return new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "long" }).format(date);
  }

  function renderHeader() {
    document.getElementById("page-label").textContent = pageNames[ui.view];
    document.getElementById("header-streak").textContent = state.streak;
    document.getElementById("today-label").textContent = formatDate(new Date());
    const soundToggle = document.getElementById("sound-toggle");
    soundToggle.setAttribute("aria-pressed", String(state.soundEnabled));
    soundToggle.setAttribute("aria-label", state.soundEnabled ? "Tắt hiệu ứng âm thanh" : "Bật hiệu ứng âm thanh");
    document.getElementById("sound-label").textContent = state.soundEnabled ? "Âm thanh bật" : "Âm thanh tắt";
    document.querySelectorAll(".nav-link").forEach(function (button) {
      button.classList.toggle("active", button.dataset.view === ui.view);
      if (button.dataset.view === ui.view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    renderStorageNotice();
  }

  function render() {
    renderHeader();
    const renderers = {
      home: renderHome,
      study: renderStudy,
      exercises: renderExercises,
      cards: renderFlashcards,
      dictionary: renderDictionary,
      bonus: renderBonus,
      progress: renderProgress
    };
    appView.innerHTML = renderers[ui.view]();
  }

  function renderChapterList() {
    return '<div class="lesson-list">' + curriculum.chapters.map(function (chapter) {
      const stats = chapterStats(chapter);
      const locked = chapter.id > state.unlockedThrough;
      const title = chapter.titleVi || chapter.title;
      const rowTag = locked ? "div" : "button";
      const rowAttributes = locked ? "" :
        ' type="button" data-action="start-study" data-chapter="' + chapter.id +
        '" aria-label="Ôn lại ' + escapeHtml(chapter.code + " · " + title) + '"';
      return '<' + rowTag + ' class="lesson-row' + (locked ? " locked" : " available") + '"' + rowAttributes + '>' +
        '<div class="lesson-code">' + escapeHtml(chapter.code) + '</div>' +
        '<div><div class="lesson-title">' + escapeHtml(title) + '</div>' +
        '<div class="lesson-meta">' + (locked ? "Hoàn thành chương trước để mở khóa" : stats.mastered + "/" + stats.total + " mục đã thuộc · Bấm để ôn lại") + '</div></div>' +
        '<div class="lesson-progress" aria-label="Tiến độ ' + stats.percent + '%"><span style="width:' + stats.percent + '%"></span></div>' +
        (locked ? '<div class="lock-note">🔒 Khóa</div>' :
          '<div class="lesson-percent">' + stats.percent + '%</div>') +
        '</' + rowTag + '>';
    }).join("") + '</div>';
  }

  function renderHome() {
    const all = allStats();
    const active = unlockedChapter();
    const activeStats = chapterStats(active);
    const dailyCount = state.dailyItems.length;
    const dailyPercent = Math.min(100, Math.round(dailyCount / state.dailyGoal * 100));
    const dueCount = dueReviewCount();
    const daysLeft = Math.max(0, Math.ceil((new Date(2027, 3, 1) - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 86400000));
    return '<section class="hero"><div class="hero-content">' +
      '<div class="eyebrow">MỤC TIÊU · THÁNG 4/2027 · ' + daysLeft + ' NGÀY NỮA</div>' +
      '<h1>Chào bạn, hôm nay mình học gì?</h1>' +
      '<p>Mỗi từ vựng đều có pinyin, nghĩa và ví dụ. Học vững từng chương để tiến gần hơn đến TOCFL A2 và hành trình du học Đài Loan.</p>' +
      '<button class="hero-action" data-action="start-study" data-chapter="' + active.id + '">Tiếp tục ' + escapeHtml(active.code) + '<span>→</span></button>' +
      '</div></section>' +
      '<div class="stat-grid">' +
      statCard("TỪ & KÝ TỰ ĐÃ THUỘC", all.mastered, "/" + all.total, "Cần đúng 3 lần liên tiếp mỗi mục") +
      statCard("CHƯƠNG HIỆN TẠI", escapeHtml(active.code), "· " + activeStats.percent + "%", escapeHtml(active.titleVi || active.title)) +
      statCard("CHUỖI NGÀY HỌC", state.streak, "ngày", state.lastStudyDate === todayKey ? "Bạn đã học hôm nay" : "Một chút hôm nay nhé") +
      statCard("ĐIỂM KINH NGHIỆM", state.xp, "XP", "Mỗi câu đúng nhận 10 XP") +
      '</div>' +
      '<section class="section-head"><div><h2>Chương trình học</h2><p>Mở khóa lần lượt — chương sau chỉ mở khi chương trước đạt đúng 100%.</p>' +
      (dueCount > 0 ?
        '<p class="lesson-meta">Cần ôn hôm nay: ' + dueCount + ' mục · <button class="text-button" type="button" data-action="start-study" data-chapter="' + active.id + '">Ôn ngay</button></p>' :
        '<p class="lesson-meta">Không có mục cần ôn hôm nay</p>') +
      '</div>' +
      '<button class="text-button" data-action="navigate" data-view="progress">Xem tiến độ →</button></section>' +
      renderChapterList() +
      '<section class="chapter-list-extra"><div class="section-head"><div><h2>Mục tiêu hằng ngày</h2><p>Đếm số từ/ký tự khác nhau bạn trả lời đúng hôm nay.</p></div></div>' +
      '<div class="progress-panel"><div class="goal-form-row"><div class="lesson-meta">Hôm nay <strong>' + dailyCount + '</strong> / ' + state.dailyGoal + ' mục tiêu</div>' +
      '<div class="lesson-progress"><span style="width:' + dailyPercent + '%"></span></div>' +
      '<form class="goal-form" data-form="goal"><label class="lesson-meta" for="daily-goal">Mục tiêu / ngày</label>' +
      '<input id="daily-goal" name="goal" type="number" min="1" max="100" value="' + state.dailyGoal + '" aria-label="Số từ mục tiêu mỗi ngày">' +
      '<button class="small-button" type="submit">Lưu</button></form></div></div></section>';
  }

  function statCard(label, value, suffix, note) {
    return '<div class="stat-card"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + '<small>' + suffix + '</small></div><div class="stat-note">' + note + '</div></div>';
  }

  function chapterSelect(selectedId, dataName) {
    return '<select class="chapter-select" data-change="' + dataName + '" aria-label="Chọn chương">' +
      curriculum.chapters.map(function (chapter) {
        const locked = chapter.id > state.unlockedThrough;
        return '<option value="' + chapter.id + '"' + (chapter.id === selectedId ? " selected" : "") +
          (locked ? " disabled" : "") + '>' + escapeHtml(chapter.code + " · " + (chapter.titleVi || chapter.title)) +
          (locked ? " · Khóa" : "") + '</option>';
      }).join("") + '</select>';
  }

  function startStudy(chapterId) {
    const id = Number(chapterId);
    if (!Number.isInteger(id) || id < 0 || id > state.unlockedThrough) {
      notify("Chương này đang khóa. Hãy hoàn thành chương trước đạt 100%.");
      return;
    }
    ui.activeChapter = id;
    ui.view = "study";
    ui.reviewing = chapterStats(curriculum.chapters[id]).complete;
    ui.answer = null;
    ui.quizItemId = null;
    ui.sessionSeen = [];
    prepareQuestion();
    render();
  }

  function pickQuestion(chapter) {
    const items = chapterItems(chapter);
    if (!items.length) return null;
    const unmastered = items.filter(function (item) { return !itemProgress(item).mastered; });
    let candidates;
    if (unmastered.length) {
      const minStreak = Math.min.apply(null, unmastered.map(function (item) { return itemProgress(item).streak; }));
      const lowestStreak = unmastered.filter(function (item) { return itemProgress(item).streak === minStreak; });
      const unseen = lowestStreak.filter(function (item) { return ui.sessionSeen.indexOf(item.id) === -1; });
      candidates = unseen.length ? unseen : lowestStreak;
    } else {
      const unseen = items.filter(function (item) { return ui.sessionSeen.indexOf(item.id) === -1; });
      candidates = unseen.length ? unseen : items;
      const due = candidates.filter(function (item) { return itemProgress(item).dueAt <= Date.now(); });
      if (due.length) candidates = due;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function prepareQuestion() {
    const chapter = curriculum.chapters[ui.activeChapter];
    if (!chapter) return;
    const item = pickQuestion(chapter);
    if (!item) {
      ui.quizItemId = null;
      return;
    }
    ui.quizItemId = item.id;
    ui.sessionSeen.push(item.id);
    const meanings = Array.from(new Set(chapterItems(chapter).map(function (entry) { return entry.vi; }))).filter(Boolean);
    const distractors = meanings.filter(function (meaning) { return meaning !== item.vi; });
    const options = [];
    while (distractors.length && options.length < 3) {
      const index = Math.floor(Math.random() * distractors.length);
      options.push(distractors.splice(index, 1)[0]);
    }
    options.push(item.vi);
    for (let index = options.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      const temp = options[index];
      options[index] = options[swap];
      options[swap] = temp;
    }
    ui.quizOptions = options;
  }

  function currentQuizItem() {
    const chapter = curriculum.chapters[ui.activeChapter];
    return chapter && chapterItems(chapter).find(function (item) { return item.id === ui.quizItemId; });
  }

  function renderStudy() {
    const chapter = curriculum.chapters[ui.activeChapter] || unlockedChapter();
    const stats = chapterStats(chapter);
    const progressWidth = stats.percent;
    const item = currentQuizItem();
    const grammar = chapter.grammarNotes && chapter.grammarNotes.length ?
      '<details class="grammar-details"><summary>Ghi chú ngữ pháp · ' + chapter.grammarNotes.length + ' điểm</summary><ul>' +
      chapter.grammarNotes.map(function (note) { return '<li>' + escapeHtml(note) + '</li>'; }).join("") + '</ul></details>' : "";
    let quiz;
    if (stats.complete && !ui.reviewing) {
      const next = curriculum.chapters[chapter.id + 1];
      quiz = '<div class="complete-card"><div class="complete-icon">✓</div><h2>Chương đã hoàn thành 100%</h2>' +
        '<p>Bạn đã thuộc toàn bộ ' + stats.total + ' từ và ký tự. ' +
        (next ? next.code + " đã mở khóa — bạn có thể tiếp tục chương mới hoặc ôn lại chương này." : "Bạn đã hoàn thành toàn bộ giáo trình chính!") + '</p>' +
        '<button class="secondary-button" data-action="start-study" data-chapter="' + chapter.id + '">Ôn lại ' + escapeHtml(chapter.code) + '</button> ' +
        (next ? '<button class="primary-button" data-action="start-study" data-chapter="' + next.id + '">Bắt đầu ' + escapeHtml(next.code) + ' →</button>' :
          '<button class="primary-button" data-action="navigate" data-view="bonus">Học thêm từ vựng SPIL →</button>') +
        '</div>';
    } else if (!item) {
      quiz = '<div class="empty-state">Chương này chưa có mục để luyện tập.</div>';
    } else {
      const progress = itemProgress(item);
      const answered = ui.answer !== null;
      const choices = ui.quizOptions.map(function (choice, index) {
        let classes = "choice-button";
        if (answered && choice === item.vi) classes += " correct";
        if (answered && choice === ui.answer.selected && !ui.answer.correct) classes += " incorrect";
        return '<button class="' + classes + '" data-action="answer" data-choice="' + index + '"' + (answered ? " disabled" : "") + '>' + escapeHtml(choice) + '</button>';
      }).join("");
      const reveal = answered ?
        '<div class="answer-reveal ' + (ui.answer.correct ? "correct-reveal" : "incorrect-reveal") + '">' +
        '<div><strong>' + (ui.answer.correct ? "Chính xác!" : "Chưa đúng — hãy ghi nhớ nhé") + '</strong>' +
        '<p>' + escapeHtml(item.hanzi) + ' · ' + escapeHtml(item.pinyin) + ' · ' + escapeHtml(item.vi) + '</p></div>' +
        '<button class="primary-button" data-action="next-question">Câu tiếp theo → (Enter)</button></div>' : "";
      quiz = '<div class="quiz-card"><div class="quiz-topline"><span>' + escapeHtml(chapter.code) + ' · ' + escapeHtml(item.kind) + '</span>' +
        '<span>Đã thuộc ' + stats.mastered + '/' + stats.total + '</span></div>' +
        '<div class="quiz-progress-wrap"><span style="width:' + progressWidth + '%"></span></div>' +
        '<div class="quiz-word" lang="zh-Hant">' + escapeHtml(item.hanzi) + '</div>' +
        '<div class="quiz-kind">' + (item.kind === "Ký tự" ? "Nhận diện ký tự" : "Từ vựng") + '</div>' +
        '<p class="quiz-question">Chọn nghĩa tiếng Việt phù hợp:</p><div class="choice-grid">' + choices + '</div>' + reveal +
        '<p class="mastery-hint">Cần trả lời đúng 3 lần liên tiếp để ghi nhận đã thuộc. Lần này: ' + progress.streak + '/3 đúng liên tiếp.</p></div>';
    }
    return '<div class="eyebrow">LUYỆN NHỚ CHỦ ĐỘNG</div><h1 class="page-heading">Học đến khi thật sự nhớ.</h1>' +
      '<p class="page-subtitle">Nhìn chữ Hán, chọn nghĩa tiếng Việt. Sau khi trả lời, bạn sẽ thấy pinyin và nghĩa đầy đủ.</p>' +
      '<div class="study-toolbar">' + chapterSelect(chapter.id, "study-chapter") +
      '<span class="lesson-meta">Hoàn thành ' + stats.percent + '% · cần 100% để mở chương tiếp theo</span></div>' +
      grammar + quiz;
  }

  function renderExercises() {
    const chapter = curriculum.chapters[ui.exerciseChapter] || unlockedChapter();
    const exercises = Array.isArray(curriculum.sentenceExercises) ?
      curriculum.sentenceExercises.filter(function (exercise) { return exercise.chapterId === chapter.id; }) : [];
    if (!exercises.length) {
      return '<div class="eyebrow">ỨNG DỤNG TỪ VỰNG</div><h1 class="page-heading">Bài tập câu và hội thoại.</h1>' +
        '<p class="page-subtitle">Chọn chương đã mở để luyện các câu dài hơn, hội thoại và đoạn đọc ngắn.</p>' +
        '<div class="study-toolbar">' + chapterSelect(chapter.id, "exercise-chapter") + '</div>' +
        '<div class="empty-state">Chương này chưa có bài tập câu.</div>';
    }
    const index = ui.exerciseIndex % exercises.length;
    const exercise = exercises[index];
    if (ui.exerciseChoiceOrder.length !== exercise.choices.length) prepareExerciseChoices();
    const answered = ui.exerciseAnswer !== null;
    const correctChoiceIndex = ui.exerciseChoiceOrder.indexOf(exercise.answerIndex);
    const choices = ui.exerciseChoiceOrder.map(function (choiceIndex, optionIndex) {
      let classes = "choice-button";
      if (answered && choiceIndex === exercise.answerIndex) classes += " correct";
      if (answered && optionIndex === ui.exerciseAnswer && optionIndex !== correctChoiceIndex) classes += " incorrect";
      return '<button class="' + classes + '" data-action="answer-exercise" data-choice="' + optionIndex + '"' +
        (answered ? " disabled" : "") + ' lang="zh-Hant">' + escapeHtml(exercise.choices[choiceIndex]) + '</button>';
    }).join("");
    const reveal = answered ?
      '<div class="answer-reveal ' + (ui.exerciseAnswer === correctChoiceIndex ? "correct-reveal" : "incorrect-reveal") + '">' +
      '<div><strong>' + (ui.exerciseAnswer === correctChoiceIndex ? "Chính xác!" : "Chưa đúng — xem lại cách dùng nhé") + '</strong>' +
      '<p><span lang="vi">' + escapeHtml(exercise.translation) + '</span><br>' +
      '<span>' + escapeHtml(exercise.pinyin) + '</span><br>' + escapeHtml(exercise.explanation) + '</p></div>' +
      '<button class="primary-button" data-action="next-exercise">Bài tiếp theo → (Enter)</button></div>' : "";
    return '<div class="eyebrow">ỨNG DỤNG TỪ VỰNG · DẠNG BÀI THAM KHẢO WORKBOOK</div>' +
      '<h1 class="page-heading">Đưa từ vựng vào câu thật.</h1>' +
      '<p class="page-subtitle">Luyện hội thoại, điền câu và đọc hiểu ngắn theo chủ điểm từng bài. Nội dung câu hỏi được biên soạn mới để ôn lại từ vựng và ngữ pháp.</p>' +
      '<div class="study-toolbar">' + chapterSelect(chapter.id, "exercise-chapter") +
      '<span class="lesson-meta">' + escapeHtml(chapter.code) + ' · ' + (index + 1) + ' / ' + exercises.length + ' bài</span></div>' +
      '<article class="exercise-card"><div class="quiz-topline"><span>' + escapeHtml(exercise.type) + '</span>' +
      '<span>Bài ' + (index + 1) + ' / ' + exercises.length + '</span></div>' +
      '<div class="exercise-context" lang="zh-Hant">' + escapeHtml(exercise.text).replace(/\n/g, "<br>") + '</div>' +
      '<p class="exercise-prompt">' + escapeHtml(exercise.prompt) + '</p>' +
      '<div class="choice-grid">' + choices + '</div>' + reveal + '</article>' +
      '<p class="exercise-note">Bài tập này giúp luyện ứng dụng; không ảnh hưởng tiến độ thuộc từ và XP.</p>';
  }

  function answerExercise(choiceIndex) {
    if (ui.exerciseAnswer !== null) return;
    const chapter = curriculum.chapters[ui.exerciseChapter] || unlockedChapter();
    const exercises = (curriculum.sentenceExercises || []).filter(function (exercise) { return exercise.chapterId === chapter.id; });
    const exercise = exercises[ui.exerciseIndex % exercises.length];
    const selected = Number(choiceIndex);
    if (!exercise || !Number.isInteger(selected) || selected < 0 || selected >= ui.exerciseChoiceOrder.length) return;
    playAnswerSound(ui.exerciseChoiceOrder[selected] === exercise.answerIndex);
    ui.exerciseAnswer = selected;
    render();
  }

  function prepareExerciseChoices() {
    const chapter = curriculum.chapters[ui.exerciseChapter] || unlockedChapter();
    const exercises = (curriculum.sentenceExercises || []).filter(function (exercise) { return exercise.chapterId === chapter.id; });
    const exercise = exercises[ui.exerciseIndex % exercises.length];
    ui.exerciseChoiceOrder = exercise ? exercise.choices.map(function (choice, index) { return index; }) : [];
    for (let index = ui.exerciseChoiceOrder.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      const temp = ui.exerciseChoiceOrder[index];
      ui.exerciseChoiceOrder[index] = ui.exerciseChoiceOrder[swap];
      ui.exerciseChoiceOrder[swap] = temp;
    }
  }

  function recordStudyDay() {
    if (state.lastStudyDate !== todayKey) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      state.streak = state.lastStudyDate === localDateKey(yesterday) ? state.streak + 1 : 1;
      state.lastStudyDate = todayKey;
    }
  }

  function nextInterval(progress) {
    if (!progress.interval) return 1;
    return Math.min(365, Math.max(progress.interval + 1, Math.round(progress.interval * progress.ease)));
  }

  function answerQuestion(choiceIndex) {
    if (ui.answer) return;
    const item = currentQuizItem();
    if (!item) return;
    const selected = ui.quizOptions[Number(choiceIndex)];
    if (typeof selected !== "string") return;
    const correct = selected === item.vi;
    playAnswerSound(correct);
    speakChinese(item.hanzi);
    const progress = itemProgress(item);
    recordStudyDay();
    if (correct) {
      state.xp += 10;
      progress.streak += 1;
      progress.repetitions += 1;
      if (!progress.mastered && progress.streak >= 3) {
        progress.mastered = true;
        state.xp += 5;
        notify("Đã thuộc: " + item.hanzi + " · " + item.vi);
      }
      if (state.dailyItems.indexOf(item.id) === -1) {
        state.dailyItems.push(item.id);
        if (state.dailyItems.length === state.dailyGoal) notify("Đạt mục tiêu học hôm nay! Tuyệt vời.");
      }
      if (progress.mastered) {
        progress.interval = nextInterval(progress);
        progress.dueAt = Date.now() + progress.interval * 86400000;
      } else {
        progress.interval = 0;
        progress.dueAt = 0;
      }
    } else {
      progress.streak = 0;
      progress.mastered = false;
      progress.dueAt = 0;
      progress.interval = 0;
      progress.ease = Math.max(1.3, (progress.ease || 2.5) - 0.2);
    }
    state.progress[item.id] = progress;
    ui.answer = { correct: correct, selected: selected };
    const chapter = curriculum.chapters[ui.activeChapter];
    maybeUnlockNext(chapter);
    if (ui.reviewing && !chapterStats(chapter).complete) ui.reviewing = false;
    saveState();
    render();
  }

  function flashItems() {
    const chapter = curriculum.chapters[ui.flashChapter] || unlockedChapter();
    return chapterItems(chapter);
  }

  function renderFlashcards() {
    const chapter = curriculum.chapters[ui.flashChapter] || unlockedChapter();
    const items = flashItems();
    if (ui.flashIndex >= items.length) ui.flashIndex = 0;
    const item = items[ui.flashIndex];
    if (!item) return '<div class="empty-state">Chương này chưa có flashcard.</div>';
    const progress = itemProgress(item);
    return '<div class="eyebrow">ÔN TẬP NHẸ NHÀNG</div><h1 class="page-heading">Flashcard</h1>' +
      '<p class="page-subtitle">Lật thẻ để xem pinyin, nghĩa và ví dụ. Flashcard giúp làm quen; chỉ bài luyện tập mới tính vào mốc hoàn thành chương.</p>' +
      '<div class="study-toolbar">' + chapterSelect(chapter.id, "flash-chapter") +
      '<span class="lesson-meta">' + (progress.mastered ? "✓ Đã thuộc" : progress.streak + "/3 đúng liên tiếp") + '</span></div>' +
      '<div class="flashcard-wrap"><article class="flashcard"><div class="flashcard-label">' + escapeHtml(chapter.code) + ' · ' + escapeHtml(item.kind) + '</div>' +
      '<div class="flashcard-hanzi" lang="zh-Hant">' + escapeHtml(item.hanzi) + '</div>' +
      (ui.flashRevealed ? '<div class="flashcard-answer"><strong>' + escapeHtml(item.pinyin) + '</strong><span>' + escapeHtml(item.vi) + '</span>' +
        (item.example ? '<span lang="zh-Hant">' + escapeHtml(item.example.zh) + '</span><span>' + escapeHtml(item.example.vi) + '</span>' : "") + '</div>' :
        '<button class="secondary-button" data-action="flip">Lật thẻ để xem đáp án</button>') +
      '<div class="flashcard-actions">' +
      (ui.flashRevealed ? '<button class="secondary-button" data-action="flash-prev">← Trước</button>' : "") +
      (ui.flashRevealed ? '<button class="primary-button" data-action="flash-next">Tiếp theo →</button>' : "") +
      '</div></article><div class="flashcard-nav"><span>Thẻ ' + (ui.flashIndex + 1) + ' / ' + items.length + '</span>' +
      '<button class="text-button" data-action="flash-shuffle">Xáo trộn</button></div><p class="flashcard-hint">Mẹo: tự đọc thành tiếng trước khi lật thẻ.</p></div>';
  }

  function searchableItems() {
    return curriculum.chapters.slice(0, state.unlockedThrough + 1).reduce(function (all, chapter) {
      return all.concat(chapterItems(chapter).map(function (item) {
        return Object.assign({ chapter: chapter }, item);
      }));
    }, []);
  }

  function renderDictionary() {
    const query = ui.search.trim().toLocaleLowerCase("vi");
    const found = searchableItems().filter(function (item) {
      return !query || [item.hanzi, item.pinyin, item.vi, item.en, item.chapter.code]
        .join(" ").toLocaleLowerCase("vi").indexOf(query) !== -1;
    });
    const shown = found.slice(0, 100);
    return '<div class="eyebrow">TRA CỨU NHỮNG CHƯƠNG ĐÃ MỞ</div><h1 class="page-heading">Từ điển của bạn.</h1>' +
      '<p class="page-subtitle">Tìm theo chữ Hán, pinyin, nghĩa tiếng Việt hoặc mã chương. Chạm biểu tượng loa để nghe phát âm tiếng Quan thoại.</p>' +
      '<form class="search-form" data-form="search"><input class="search-input" name="query" type="search" value="' + escapeHtml(ui.search) +
      '" placeholder="Ví dụ: 學生, xuéshēng, học sinh..." aria-label="Tìm từ vựng">' +
      '<button class="primary-button" type="submit">Tìm</button></form>' +
      '<p class="lesson-meta">Tìm thấy ' + found.length + ' mục' + (found.length > shown.length ? " · đang hiển thị 100 mục đầu" : "") + '</p>' +
      (shown.length ? '<div class="dictionary-list">' + shown.map(function (item) {
        const example = item.example ? escapeHtml(item.example.zh) + "<br>" + escapeHtml(item.example.vi) : escapeHtml(item.chapter.code + " · " + item.kind);
        return '<article class="dictionary-row"><div><div class="dictionary-hanzi" lang="zh-Hant">' + escapeHtml(item.hanzi) + '</div>' +
          '<div class="dictionary-pinyin">' + escapeHtml(item.pinyin) + '</div></div><div class="dictionary-meaning">' + escapeHtml(item.vi) +
          (item.en ? '<div class="dictionary-pinyin">' + escapeHtml(item.en) + '</div>' : "") + '</div>' +
          '<div class="dictionary-example">' + example + '</div>' +
          '<button class="sound-button" data-action="speak" data-text="' + escapeHtml(item.hanzi) + '" aria-label="Nghe ' + escapeHtml(item.hanzi) + '">♪</button></article>';
      }).join("") + '</div>' : '<div class="empty-state">Không tìm thấy mục phù hợp trong các chương đã mở.</div>');
  }

  function renderBonus() {
    return '<div class="eyebrow">HƯỚNG ĐẾN DU HỌC & CÔNG VIỆC</div><h1 class="page-heading">Hoa ngữ chuyên ngành bán dẫn.</h1>' +
      '<p class="page-subtitle">Bộ từ vựng bổ trợ riêng về học bổng, môi trường nhà máy và công việc tại SPIL. Phần này độc lập, không ảnh hưởng điều kiện mở khóa giáo trình chính.</p>' +
      '<div class="bonus-banner"><div class="bonus-mark" lang="zh-Hant">芯</div><div><strong>Học từ liên quan đến mục tiêu của bạn</strong>' +
      '<p>Ôn từ chuyên ngành bằng flashcard và ví dụ hội thoại. Các từ này không tính vào 100% hoàn thành chương.</p></div></div>' +
      '<div class="dictionary-list">' + curriculum.spilBonus.map(function (item) {
        return '<article class="dictionary-row"><div><div class="dictionary-hanzi" lang="zh-Hant">' + escapeHtml(item.hanzi) + '</div>' +
          '<div class="dictionary-pinyin">' + escapeHtml(item.pinyin) + '</div></div><div class="dictionary-meaning">' + escapeHtml(item.vi) +
          '<div class="dictionary-pinyin">' + escapeHtml(item.en) + '</div></div>' +
          '<div class="dictionary-example">' + escapeHtml(item.example.zh) + '<br>' + escapeHtml(item.example.vi) + '</div>' +
          '<button class="sound-button" data-action="speak" data-text="' + escapeHtml(item.hanzi) + '" aria-label="Nghe ' + escapeHtml(item.hanzi) + '">♪</button></article>';
      }).join("") + '</div>';
  }

  function badgeCard(icon, name, description, earned) {
    return '<div class="badge-card' + (earned ? " earned" : "") + '"><div class="badge-icon">' + icon + '</div>' +
      '<div class="badge-name">' + name + '</div><div class="badge-desc">' + description + '</div></div>';
  }

  function renderProgress() {
    const all = allStats();
    const completedChapters = curriculum.chapters.filter(function (chapter) { return chapterStats(chapter).complete; }).length;
    const badges = [
      badgeCard("🌱", "Bắt đầu", "Trả lời đúng câu đầu tiên", state.xp > 0),
      badgeCard("📚", "100 mục", "Thuộc 100 từ hoặc ký tự", all.mastered >= 100),
      badgeCard("🏁", "Chương đầu tiên", "Hoàn thành một chương 100%", completedChapters > 0),
      badgeCard("🔥", "7 ngày", "Học 7 ngày liên tiếp", state.streak >= 7)
    ].join("");
    return '<div class="eyebrow">GHI NHẬN HÀNH TRÌNH CỦA BẠN</div><h1 class="page-heading">Tiến độ rõ ràng, học có động lực.</h1>' +
      '<p class="page-subtitle">Tiến độ được lưu trong trình duyệt trên thiết bị này. Không cần tài khoản, không gửi dữ liệu đi đâu.</p>' +
      '<div class="stat-grid" style="margin-top:22px">' +
      statCard("TỔNG MỤC ĐÃ THUỘC", all.mastered, "/" + all.total, "Mỗi mục cần 3 câu đúng liên tiếp") +
      statCard("CHƯƠNG HOÀN THÀNH", completedChapters, "/" + curriculum.chapters.length, "Chỉ mở chương kế tiếp ở 100%") +
      statCard("NGÀY HỌC LIÊN TỤC", state.streak, "ngày", state.lastStudyDate === todayKey ? "Đã ghi nhận hôm nay" : "Học một câu để tiếp tục chuỗi") +
      statCard("ĐIỂM KINH NGHIỆM", state.xp, "XP", "10 XP mỗi câu đúng, +5 khi thuộc từ mới") +
      '</div><section class="progress-panel"><h2>Huy hiệu</h2><div class="badge-grid">' + badges + '</div></section>' +
      '<section class="progress-panel"><h2>Tiến độ từng chương</h2>' +
      curriculum.chapters.map(function (chapter) {
        const stats = chapterStats(chapter);
        const locked = chapter.id > state.unlockedThrough;
        return '<div class="milestone-row"><div class="milestone-code">' + escapeHtml(chapter.code) + '</div>' +
          '<div class="milestone-name">' + escapeHtml(chapter.titleVi || chapter.title) + (locked ? " · khóa" : "") + '</div>' +
          '<div class="lesson-progress milestone-progress"><span style="width:' + stats.percent + '%"></span></div>' +
          '<div class="milestone-count">' + stats.percent + '%</div></div>';
      }).join("") + '</section>' +
      '<section class="progress-panel backup-panel"><h2>Sao lưu và khôi phục tiến độ</h2>' +
      '<p class="backup-copy">Tiến độ và chuỗi ngày chỉ lưu trên thiết bị này. Tải file sao lưu để chuyển sang thiết bị khác; file không được gửi lên mạng.</p>' +
      '<div class="backup-actions"><button class="secondary-button" type="button" data-action="export-backup">Tải file sao lưu</button>' +
      '<button class="secondary-button" type="button" data-action="choose-backup">Khôi phục từ file</button>' +
      '<input id="backup-file" class="visually-hidden" type="file" accept=".json,application/json" aria-label="Chọn file sao lưu tiến độ"></div>' +
      '<p class="backup-help">Khôi phục sẽ thay thế tiến độ đang có trên thiết bị này.</p></section>' +
      '<div class="reset-row"><button class="danger-button" data-action="reset">Xóa toàn bộ tiến độ trên thiết bị này</button></div>';
  }

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove("show"); }, 2800);
  }

  function playAnswerSound(correct) {
    if (!state.soundEnabled) return;
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return;
    try {
      if (!audioContext) audioContext = new AudioContextConstructor();
      if (audioContext.state === "suspended") audioContext.resume();
      const now = audioContext.currentTime;
      const notes = correct ? [659.25, 880] : [293.66];
      notes.forEach(function (frequency, index) {
        const start = now + index * 0.11;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = correct ? "sine" : "triangle";
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.13, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.17);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.18);
      });
    } catch (error) {
      console.error("Không thể phát hiệu ứng âm thanh:", error);
    }
  }

  function speakChinese(text) {
    const audioUrl = new URL("https://translate.google.com/translate_tts");
    audioUrl.searchParams.set("ie", "UTF-8");
    audioUrl.searchParams.set("q", text);
    audioUrl.searchParams.set("tl", "zh-TW");
    audioUrl.searchParams.set("client", "tw-ob");
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (activeSpeechAudio) {
      activeSpeechAudio.pause();
      activeSpeechAudio.currentTime = 0;
    }

    const audio = new Audio(audioUrl.href);
    activeSpeechAudio = audio;
    let fallbackStarted = false;
    const useBrowserSpeech = function (error) {
      if (activeSpeechAudio !== audio || fallbackStarted) return;
      fallbackStarted = true;
      console.error("Không thể tải âm thanh phát âm tiếng Trung:", error);
      if (!speechAudioWarningShown) {
        notify("Không tải được âm thanh chuẩn qua mạng; ứng dụng sẽ thử dùng giọng tiếng Trung trên thiết bị.");
        speechAudioWarningShown = true;
      }
      speakChineseWithBrowser(text);
    };
    audio.addEventListener("error", useBrowserSpeech, { once: true });
    audio.addEventListener("ended", function () {
      if (activeSpeechAudio === audio) activeSpeechAudio = null;
    }, { once: true });
    const playback = audio.play();
    if (playback && typeof playback.catch === "function") playback.catch(useBrowserSpeech);
  }

  function speakChineseWithBrowser(text) {
    if (!("speechSynthesis" in window)) {
      notify("Trình duyệt này chưa hỗ trợ phát âm. Thử mở bằng Chrome hoặc Edge.");
      return;
    }
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(function (item) {
      return /^zh-(tw|hk|mo)|^zh-hant/i.test(item.lang);
    }) || voices.find(function (item) {
      return /^zh/i.test(item.lang);
    });
    if (!voice) {
      if (!speechVoiceWarningShown) {
        notify("Thiết bị chưa có giọng đọc tiếng Trung. Hãy cài giọng nói Chinese (Traditional, Taiwan) trong cài đặt ngôn ngữ rồi mở lại ứng dụng.");
        speechVoiceWarningShown = true;
      }
      return;
    }
    speechVoiceWarningShown = false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.82;
    utterance.onerror = function (event) {
      if (event.error === "canceled" || event.error === "interrupted") return;
      console.error("Không thể phát giọng đọc tiếng Trung:", event.error);
      notify("Trình duyệt không thể phát giọng đọc. Hãy thử chọn lại giọng đọc tiếng Trung trong cài đặt.");
    };
    window.speechSynthesis.speak(utterance);
  }

  function navigate(view) {
    if (!pageNames[view]) return;
    ui.view = view;
    if (view === "exercises") {
      ui.exerciseChapter = Math.min(ui.exerciseChapter, state.unlockedThrough);
      ui.exerciseAnswer = null;
      prepareExerciseChoices();
    }
    if (view === "study" && !ui.quizItemId && !ui.answer) {
      ui.activeChapter = Math.min(ui.activeChapter, state.unlockedThrough);
      ui.reviewing = chapterStats(curriculum.chapters[ui.activeChapter]).complete;
      prepareQuestion();
    }
    render();
  }

  document.addEventListener("click", function (event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "navigate") navigate(button.dataset.view);
    if (action === "start-study") startStudy(button.dataset.chapter);
    if (action === "answer") answerQuestion(button.dataset.choice);
    if (action === "answer-exercise") answerExercise(button.dataset.choice);
    if (action === "export-backup") exportBackup();
    if (action === "choose-backup") document.getElementById("backup-file").click();
    if (action === "install-app") {
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        promptEvent.prompt().then(function () { return promptEvent.userChoice; })
          .then(function (choice) {
            notify(choice.outcome === "accepted" ? "Đã bắt đầu cài ứng dụng." : "Bạn có thể cài ứng dụng sau từ menu trình duyệt.");
          })
          .catch(function (error) {
            console.error("Không thể mở yêu cầu cài ứng dụng:", error);
            notify("Không thể mở yêu cầu cài đặt. Hãy dùng menu của trình duyệt.");
          });
      } else {
        notify("Cài trên iPhone/iPad: Safari > Chia sẻ > Thêm vào MH chính. Trên Chrome/Edge: mở menu rồi chọn Cài đặt ứng dụng.");
      }
    }
    if (action === "next-exercise") {
      const chapter = curriculum.chapters[ui.exerciseChapter] || unlockedChapter();
      const count = (curriculum.sentenceExercises || []).filter(function (exercise) { return exercise.chapterId === chapter.id; }).length;
      ui.exerciseIndex = count ? (ui.exerciseIndex + 1) % count : 0;
      ui.exerciseAnswer = null;
      prepareExerciseChoices();
      render();
    }
    if (action === "next-question") {
      ui.answer = null;
      ui.sessionSeen = ui.sessionSeen.length >= chapterItems(curriculum.chapters[ui.activeChapter]).length ? [] : ui.sessionSeen;
      prepareQuestion();
      render();
    }
    if (action === "flip") { ui.flashRevealed = true; render(); }
    if (action === "flash-next" || action === "flash-prev") {
      const items = flashItems();
      const direction = action === "flash-next" ? 1 : -1;
      ui.flashIndex = (ui.flashIndex + direction + items.length) % items.length;
      ui.flashRevealed = true;
      render();
    }
    if (action === "flash-shuffle") {
      ui.flashIndex = Math.floor(Math.random() * flashItems().length);
      ui.flashRevealed = false;
      render();
    }
    if (action === "speak") {
      speakChinese(button.dataset.text);
    }
    if (action === "toggle-sound") {
      state.soundEnabled = !state.soundEnabled;
      saveState();
      renderHeader();
      notify(state.soundEnabled ? "Đã bật hiệu ứng âm thanh." : "Đã tắt hiệu ứng âm thanh.");
    }
    if (action === "reset" && window.confirm("Bạn có chắc muốn xóa toàn bộ tiến độ học trên thiết bị này? Hành động này không thể hoàn tác.")) {
      state = initialState();
      ui.activeChapter = 0;
      ui.reviewing = false;
      ui.flashChapter = 0;
      ui.quizItemId = null;
      ui.answer = null;
      ui.sessionSeen = [];
      saveState();
      notify("Đã xóa tiến độ trên thiết bị này.");
      render();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof Element && target.closest("input, select, textarea, [contenteditable='true'], a, button:not(:disabled)")) return;
    const nextAction = ui.view === "exercises" && ui.exerciseAnswer !== null ? "next-exercise" :
      ui.view === "study" && ui.answer !== null ? "next-question" : "";
    if (!nextAction) return;
    const nextButton = appView.querySelector('[data-action="' + nextAction + '"]');
    if (!nextButton) return;
    event.preventDefault();
    nextButton.click();
  });

  document.addEventListener("change", function (event) {
    const select = event.target;
    if (select.id === "backup-file") {
      const file = select.files && select.files[0];
      select.value = "";
      if (file) importBackup(file);
      return;
    }
    if (!select.matches("[data-change]")) return;
    const id = Number(select.value);
    if (!Number.isInteger(id) || id < 0 || id > state.unlockedThrough) return;
    if (select.dataset.change === "study-chapter") {
      ui.activeChapter = id;
      ui.reviewing = chapterStats(curriculum.chapters[id]).complete;
      ui.quizItemId = null;
      ui.answer = null;
      ui.sessionSeen = [];
      prepareQuestion();
    } else if (select.dataset.change === "flash-chapter") {
      ui.flashChapter = id;
      ui.flashIndex = 0;
      ui.flashRevealed = false;
    } else if (select.dataset.change === "exercise-chapter") {
      ui.exerciseChapter = id;
      ui.exerciseIndex = 0;
      ui.exerciseAnswer = null;
      prepareExerciseChoices();
    }
    render();
  });

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  window.addEventListener("appinstalled", function () {
    deferredInstallPrompt = null;
    notify("Ứng dụng đã được cài đặt trên thiết bị này.");
  });

  document.addEventListener("submit", function (event) {
    const form = event.target;
    if (!form.matches("[data-form]")) return;
    event.preventDefault();
    if (form.dataset.form === "goal") {
      const value = Number(new FormData(form).get("goal"));
      if (!Number.isInteger(value) || value < 1 || value > 100) {
        notify("Mục tiêu cần là số nguyên từ 1 đến 100.");
        return;
      }
      state.dailyGoal = value;
      saveState();
      notify("Đã cập nhật mục tiêu hằng ngày.");
      render();
    }
    if (form.dataset.form === "search") {
      ui.search = String(new FormData(form).get("query") || "");
      render();
      const input = appView.querySelector(".search-input");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  });

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./service-worker.js").catch(function (error) {
      console.error("Không thể đăng ký chế độ offline:", error);
      notify("Chưa thể bật chế độ dùng offline. Hãy mở lại ứng dụng khi có kết nối mạng.");
    });
  }
  render();
})();
