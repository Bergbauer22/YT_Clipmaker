/* i18n ---------------------------------------------------------------------
   Strings for the whole UI. `data-i18n*` attributes in index.html are resolved
   by applyI18n(); dynamic strings go through t().                            */

const I18N = {
  en: {
    'doc.title': 'YT Clipmaker — YouTube clips for Resolve',
    'app.tagline': 'YouTube clips, edit-ready',

    'url.placeholder': 'Paste a YouTube URL or video ID …',
    'btn.load': 'Load',
    'btn.loading': 'Loading …',
    'btn.history': 'History',
    'btn.help': 'Keyboard shortcuts (?)',
    'btn.settings': 'Settings (S)',

    'empty.title': 'No video loaded',
    'empty.hint': 'Paste a URL above and press Enter.',

    'tr.playPause': 'Play / pause (Space)',
    'tr.stepBack': 'One frame back (←)',
    'tr.stepFwd': 'One frame forward (→)',
    'tr.loop': 'Loop',
    'tr.loopTitle': 'Loop the selection (P)',
    'tr.rate': 'Speed',
    'tr.mute': 'Mute (M)',

    'tl.zoom': 'Zoom',
    'tl.zoomIn': 'Zoom in (Z)',
    'tl.zoomOut': 'Zoom out (Shift+Z)',
    'tl.zoomSel': 'To selection',
    'tl.zoomSelTitle': 'Fit the view to the selection (F)',
    'tl.fit': 'Whole video',
    'tl.fitTitle': 'Show the whole video (Shift+F)',
    'tl.hint': 'Scroll = zoom · Shift+scroll = pan · drag the bar below',
    'tl.flagIn': 'IN',
    'tl.flagOut': 'OUT',
    'tl.handleIn': 'Drag the in point',
    'tl.handleOut': 'Drag the out point',

    'io.in': 'In point',
    'io.out': 'Out point',
    'io.setIn': 'Set to playhead (I)',
    'io.setOut': 'Set to playhead (O)',
    'io.gotoIn': 'Jump to in point (Shift+I)',
    'io.gotoOut': 'Jump to out point (Shift+O)',
    'io.selection': 'Selection',
    'io.frames': '{n} frames',

    'side.noVideo': 'No video loaded yet',
    'side.export': 'Export',
    'side.copyCli': 'Copy CLI',
    'side.copyCliTitle': 'Copy the equivalent yt-dlp command',
    'side.resolution': 'Resolution',
    'side.format': 'Format',
    'side.exportBtn': 'Export clip',
    'side.queueBtn': 'Save as segment',
    'side.segments': 'Segments',
    'side.exportAll': 'Export all',
    'side.downloads': 'Downloads',
    'side.openFolder': 'Open folder',
    'side.noDownloads': 'No downloads yet.',
    'side.segLoad': 'Load selection',
    'side.segDel': 'Remove',
    'side.chapters': '{n} chapters',

    'job.cancel': 'Cancel',
    'job.reveal': 'Show in Explorer',
    'job.copyPath': 'Copy path',
    'job.remove': 'Remove from list',
    'job.queued': 'Queued',
    'job.downloading': 'Downloading',
    'job.muxing': 'Muxing streams',
    'job.converting': 'Converting',
    'job.done': 'Done',
    'job.error': 'Failed',
    'job.cancelled': 'Cancelled',

    'set.title': 'Settings',
    'set.language': 'Language',
    'set.defaultRes': 'Default resolution',
    'set.defaultFormat': 'Default format',
    'set.output': 'Output folder',
    'set.browse': 'Browse …',
    'set.h264': 'Prefer H.264',
    'set.h264sub': 'Avoids VP9/AV1 — DaVinci Resolve is much happier with it.',
    'set.keyframes': 'Force keyframes at cut points',
    'set.keyframesSub': 'Exact start/end instead of up to 10 s of drift. Slightly slower.',
    'set.restrict': 'ASCII-safe file names',
    'set.restrictSub': 'No umlauts or special characters — avoids media pool issues.',
    'set.frames': 'Show frame counter',
    'set.framesSub': 'Displays the frame number next to the timecode.',
    'set.fragments': 'Parallel fragments',
    'set.savedHint': 'Saved automatically to settings.json.',
    'set.done': 'Done',

    'help.title': 'Keyboard shortcuts',
    'help.playPause': 'Play / pause',
    'help.frame': 'One frame back / forward',
    'help.second': '1 second',
    'help.tenSeconds': '10 seconds',
    'help.fiveSeconds': '5 seconds back / forward',
    'help.setInOut': 'Set in / out point to playhead',
    'help.gotoInOut': 'Jump to in / out point',
    'help.reset': 'Reset selection',
    'help.loop': 'Loop the selection (preview)',
    'help.homeEnd': 'Start / end of video',
    'help.percent': 'Jump to 10 % … 90 %',
    'help.mute': 'Mute',
    'help.rate': 'Playback speed',
    'help.segment': 'Save selection as a segment',
    'help.export': 'Export clip',
    'help.zoomIn': 'Zoom timeline in / out',
    'help.zoomSel': 'Fit view to selection',
    'help.zoomFit': 'Show whole video',
    'help.modals': 'Settings / this help',

    'rec.title': 'Recently loaded',
    'rec.empty': 'Nothing loaded yet.',
    'rec.clear': 'Clear all',
    'rec.remove': 'Remove from history',
    'rec.confirmClear': 'Clear the whole history?',

    'fmt.mp4': 'MP4 (H.264/AAC)',
    'fmt.dnxhr': 'MOV (DNxHR HQ + PCM)',
    'fmt.prores': 'MOV (ProRes 422 + PCM)',
    'fmt.audio': 'Audio only (M4A)',

    'hint.mp4': 'Muxed straight from YouTube. Smallest file, fastest export.',
    'hint.dnxhr': 'Transcoded after download. Best pick for Resolve on Windows — smooth scrubbing, reliable audio.',
    'hint.prores': 'Transcoded after download. Worth it if your project already runs on ProRes.',
    'hint.audio': 'Just the audio track as M4A.',

    'combo.favs': 'Favourites',
    'combo.others': 'All options',
    'combo.star': 'Pin to top',
    'combo.unstar': 'Remove from favourites',

    'toast.exportStarted': 'Export started.',
    'toast.segmentSaved': 'Segment saved.',
    'toast.segmentShort': 'Selection is too short.',
    'toast.selectionReset': 'Selection reset.',
    'toast.pathCopied': 'Path copied — just drag it into the Resolve media pool.',
    'toast.cliCopied': 'yt-dlp command copied to clipboard.',
    'toast.loadFirst': 'Load a video first.',
    'toast.folderSet': 'Output folder updated.',
    'toast.badTimecode': 'Could not read that timecode. Examples: 90 · 1:30 · 00:01:30.500',
    'toast.resFallback': '{wanted}p is not available — picked {pick}p instead.',
    'toast.embedError': 'This video cannot be embedded. Downloading may still work.',
    'toast.rate': 'Speed {rate}×',
    'toast.historyCleared': 'History cleared.',
    'toast.langChanged': 'Language set to English.',
  },

  de: {
    'doc.title': 'YT Clipmaker — YouTube-Ausschnitte für Resolve',
    'app.tagline': 'YouTube-Ausschnitte, schnittfertig',

    'url.placeholder': 'YouTube-URL oder Video-ID einfügen …',
    'btn.load': 'Laden',
    'btn.loading': 'Lädt …',
    'btn.history': 'Verlauf',
    'btn.help': 'Tastenkürzel (?)',
    'btn.settings': 'Einstellungen (S)',

    'empty.title': 'Kein Video geladen',
    'empty.hint': 'URL oben einfügen und Enter drücken.',

    'tr.playPause': 'Play / Pause (Space)',
    'tr.stepBack': 'Ein Frame zurück (←)',
    'tr.stepFwd': 'Ein Frame vor (→)',
    'tr.loop': 'Loop',
    'tr.loopTitle': 'Auswahl loopen (P)',
    'tr.rate': 'Tempo',
    'tr.mute': 'Stumm (M)',

    'tl.zoom': 'Zoom',
    'tl.zoomIn': 'Reinzoomen (Z)',
    'tl.zoomOut': 'Rauszoomen (Shift+Z)',
    'tl.zoomSel': 'Auf Auswahl',
    'tl.zoomSelTitle': 'Ansicht auf die Auswahl legen (F)',
    'tl.fit': 'Ganzes Video',
    'tl.fitTitle': 'Ganzes Video zeigen (Shift+F)',
    'tl.hint': 'Mausrad = Zoom · Shift+Rad = Schieben · Leiste unten ziehen',
    'tl.flagIn': 'IN',
    'tl.flagOut': 'OUT',
    'tl.handleIn': 'In-Punkt ziehen',
    'tl.handleOut': 'Out-Punkt ziehen',

    'io.in': 'In-Punkt',
    'io.out': 'Out-Punkt',
    'io.setIn': 'Auf Playhead setzen (I)',
    'io.setOut': 'Auf Playhead setzen (O)',
    'io.gotoIn': 'Zum In-Punkt springen (Shift+I)',
    'io.gotoOut': 'Zum Out-Punkt springen (Shift+O)',
    'io.selection': 'Auswahl',
    'io.frames': '{n} Frames',

    'side.noVideo': 'Noch kein Video geladen',
    'side.export': 'Export',
    'side.copyCli': 'CLI kopieren',
    'side.copyCliTitle': 'Äquivalenten yt-dlp Befehl kopieren',
    'side.resolution': 'Auflösung',
    'side.format': 'Format',
    'side.exportBtn': 'Ausschnitt exportieren',
    'side.queueBtn': 'Als Segment merken',
    'side.segments': 'Segmente',
    'side.exportAll': 'Alle exportieren',
    'side.downloads': 'Downloads',
    'side.openFolder': 'Ordner öffnen',
    'side.noDownloads': 'Noch keine Downloads.',
    'side.segLoad': 'Auswahl laden',
    'side.segDel': 'Entfernen',
    'side.chapters': '{n} Kapitel',

    'job.cancel': 'Abbrechen',
    'job.reveal': 'Im Explorer zeigen',
    'job.copyPath': 'Pfad kopieren',
    'job.remove': 'Aus der Liste entfernen',
    'job.queued': 'Warteschlange',
    'job.downloading': 'Lädt',
    'job.muxing': 'Muxe Streams',
    'job.converting': 'Konvertiert',
    'job.done': 'Fertig',
    'job.error': 'Fehler',
    'job.cancelled': 'Abgebrochen',

    'set.title': 'Einstellungen',
    'set.language': 'Sprache',
    'set.defaultRes': 'Standard-Auflösung',
    'set.defaultFormat': 'Standard-Format',
    'set.output': 'Zielordner',
    'set.browse': 'Wählen …',
    'set.h264': 'H.264 bevorzugen',
    'set.h264sub': 'Vermeidet VP9/AV1 — DaVinci Resolve mag das deutlich lieber.',
    'set.keyframes': 'Keyframes an den Schnittkanten erzwingen',
    'set.keyframesSub': 'Exakte Start-/Endzeit statt bis zu 10 s Versatz. Etwas langsamer.',
    'set.restrict': 'ASCII-sichere Dateinamen',
    'set.restrictSub': 'Keine Umlaute/Sonderzeichen — verhindert Media-Pool-Probleme.',
    'set.frames': 'Framezähler anzeigen',
    'set.framesSub': 'Zeigt neben der Zeit die Framenummer an.',
    'set.fragments': 'Parallele Fragmente',
    'set.savedHint': 'Wird automatisch in settings.json gespeichert.',
    'set.done': 'Fertig',

    'help.title': 'Tastenkürzel',
    'help.playPause': 'Play / Pause',
    'help.frame': 'Ein Frame zurück / vor',
    'help.second': '1 Sekunde',
    'help.tenSeconds': '10 Sekunden',
    'help.fiveSeconds': '5 Sekunden zurück / vor',
    'help.setInOut': 'In- / Out-Punkt auf Playhead setzen',
    'help.gotoInOut': 'Zum In- / Out-Punkt springen',
    'help.reset': 'Auswahl zurücksetzen',
    'help.loop': 'Auswahl loopen (Vorschau)',
    'help.homeEnd': 'Videoanfang / -ende',
    'help.percent': 'Zu 10 % … 90 % springen',
    'help.mute': 'Stumm schalten',
    'help.rate': 'Wiedergabetempo',
    'help.segment': 'Auswahl als Segment merken',
    'help.export': 'Ausschnitt exportieren',
    'help.zoomIn': 'Timeline rein- / rauszoomen',
    'help.zoomSel': 'Ansicht auf die Auswahl legen',
    'help.zoomFit': 'Ganzes Video zeigen',
    'help.modals': 'Einstellungen / diese Hilfe',

    'rec.title': 'Zuletzt geladen',
    'rec.empty': 'Noch nichts geladen.',
    'rec.clear': 'Alle löschen',
    'rec.remove': 'Aus dem Verlauf löschen',
    'rec.confirmClear': 'Den ganzen Verlauf löschen?',

    'fmt.mp4': 'MP4 (H.264/AAC)',
    'fmt.dnxhr': 'MOV (DNxHR HQ + PCM)',
    'fmt.prores': 'MOV (ProRes 422 + PCM)',
    'fmt.audio': 'Nur Audio (M4A)',

    'hint.mp4': 'Direkt aus YouTube gemuxt. Kleinste Datei, schnellste Variante.',
    'hint.dnxhr': 'Wird nach dem Download transkodiert. Beste Wahl für Resolve auf Windows — flüssiges Scrubbing, sicherer Ton.',
    'hint.prores': 'Wird nach dem Download transkodiert. Sinnvoll, wenn dein Projekt ohnehin ProRes ist.',
    'hint.audio': 'Nur die Tonspur als M4A.',

    'combo.favs': 'Favoriten',
    'combo.others': 'Alle Optionen',
    'combo.star': 'Nach oben anheften',
    'combo.unstar': 'Aus den Favoriten entfernen',

    'toast.exportStarted': 'Export gestartet.',
    'toast.segmentSaved': 'Segment gemerkt.',
    'toast.segmentShort': 'Auswahl ist zu kurz.',
    'toast.selectionReset': 'Auswahl zurückgesetzt.',
    'toast.pathCopied': 'Pfad kopiert — in Resolve einfach ins Media Pool ziehen.',
    'toast.cliCopied': 'yt-dlp Befehl in der Zwischenablage.',
    'toast.loadFirst': 'Erst ein Video laden.',
    'toast.folderSet': 'Zielordner gesetzt.',
    'toast.badTimecode': 'Timecode nicht lesbar. Beispiele: 90 · 1:30 · 00:01:30.500',
    'toast.resFallback': '{wanted}p nicht verfügbar — {pick}p gewählt.',
    'toast.embedError': 'Das Video lässt sich nicht einbetten. Der Download kann trotzdem funktionieren.',
    'toast.rate': 'Tempo {rate}×',
    'toast.historyCleared': 'Verlauf gelöscht.',
    'toast.langChanged': 'Sprache auf Deutsch gestellt.',
  },
};

let currentLang = 'en';

function t(key, vars) {
  let s = I18N[currentLang]?.[key] ?? I18N.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  }
  return s;
}

function setLang(lang) {
  currentLang = I18N[lang] ? lang : 'en';
  document.documentElement.lang = currentLang;
  applyI18n();
}

function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  document.title = t('doc.title');
}
