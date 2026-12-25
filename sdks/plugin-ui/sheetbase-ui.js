/*!
 * Sheetbase plugin UI SDK.
 *
 * A plugin's UI bundle runs in a sandboxed frame: no cookies, no network, no
 * view of the page around it. This file is the only way out. Sheetbase puts it
 * into every bundle (include it with `<script src="sheetbase-ui.js"></script>`)
 * and `sheetbase-plugin dev` serves the same file.
 *
 *   sheetbase.onContext((context, state) => { ... });  // what to draw
 *   sheetbase.setState({ lanes: [...] });              // keep it with the block
 *   const out = await sheetbase.call('viability', { live: 92, dead: 8 });
 *   sheetbase.notify('Saved', 'success');
 *
 * `fetch` is the same door for code that expects fetch: relative paths under
 * `/operations/` reach this plugin's own operations, and nothing else.
 *
 *   const res = await fetch('/operations/viability', { method: 'POST', body: JSON.stringify({ live: 92, dead: 8 }) });
 *   const out = await res.json();
 *
 * Screens that fill in a form field call `setValue`, report sections call
 * `setSection`, and a table cell renderer registers with `onRender`. A page can
 * send the person to a place in Sheetbase with `navigate('/experiments')`.
 *
 * `call` runs one of the plugin's own operations, as the person using the page.
 * A read answers straight away. An operation that changes something makes
 * Sheetbase ask the person first; if they decline, the promise rejects.
 *
 * Messages are plain JSON; nothing here runs code from outside the frame.
 */
(function () {
  'use strict'
  var VERSION = 1
  var listeners = []
  var pending = {}
  var counter = 0
  var latest = null
  var parentWindow = window.parent
  var renderer = null

  function post(message) {
    message.sb = VERSION
    parentWindow.postMessage(message, '*')
  }

  function applyTheme(theme, tokens) {
    var root = document.documentElement
    root.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light')
    root.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
    if (tokens && typeof tokens === 'object') {
      Object.keys(tokens).forEach(function (name) {
        if (/^--sb-[a-z0-9-]+$/.test(name)) root.style.setProperty(name, tokens[name])
      })
    }
  }

  window.addEventListener('message', function (event) {
    if (event.source !== parentWindow) return
    var data = event.data
    if (!data || data.sb !== VERSION || typeof data.type !== 'string') return
    if (data.type === 'context') {
      applyTheme(data.theme, data.tokens)
      latest = { context: data.context, state: data.state }
      listeners.slice().forEach(function (fn) {
        fn(latest.context, latest.state)
      })
    } else if (data.type === 'render' && renderer) {
      Promise.resolve()
        .then(function () {
          return renderer(data.cells || [], data.context || {})
        })
        .then(
          function (cells) {
            post({ type: 'rendered', id: data.id, cells: cells || [] })
          },
          function (error) {
            post({
              type: 'rendered',
              id: data.id,
              error: error && error.message ? String(error.message) : 'The renderer failed.',
            })
          },
        )
    } else if (data.type === 'result' && pending[data.id]) {
      var entry = pending[data.id]
      delete pending[data.id]
      if (data.ok) entry.resolve(data.output)
      else {
        var failure = new Error(data.error || 'That could not be done.')
        if (data.code) failure.code = data.code
        entry.reject(failure)
      }
    }
  })

  var api = {
    version: VERSION,
    /** Called with (context, state) now (if already known) and whenever Sheetbase sends new ones. */
    onContext: function (fn) {
      listeners.push(fn)
      if (latest) fn(latest.context, latest.state)
    },
    /** Run one of this plugin's operations. Resolves with its outputs. */
    call: function (operation, input) {
      return new Promise(function (resolve, reject) {
        counter += 1
        var id = 'c' + counter
        pending[id] = { resolve: resolve, reject: reject }
        post({ type: 'call', id: id, operation: String(operation), input: input || {} })
      })
    },
    /** Keep this data with the block (up to 4 MiB of JSON). */
    setState: function (state) {
      post({ type: 'state', state: state })
    },
    /** Show a short message in Sheetbase. Tone: neutral, success, warning, danger or info. */
    notify: function (text, tone) {
      post({ type: 'notify', text: String(text), tone: tone || 'neutral' })
    },
    /**
     * fetch for this plugin's own operations: `/operations/<id>` with a JSON
     * body of inputs. Resolves with a Response whose JSON is the outputs, or
     * `{ error }` and a 4xx status. Any other address is refused.
     */
    fetch: function (url, init) {
      var path = String(url && url.url ? url.url : url)
      var match = /^(?:sheetbase:)?\/?operations\/([a-z][a-z0-9-]{0,48})\/?$/.exec(path.split('?')[0])
      if (!match) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Only /operations/<id> can be fetched here.' }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      var body = {}
      try {
        if (init && typeof init.body === 'string' && init.body) body = JSON.parse(init.body)
      } catch (e) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'The body has to be JSON.' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return api.call(match[1], body).then(
        function (output) {
          return new Response(JSON.stringify(output), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        },
        function (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          })
        },
      )
    },
    /**
     * Ask Sheetbase to do something for this screen, as the person using it:
     * `blocks.list`, `blocks.insertBelow`, `files.list`, `files.read`,
     * `registry.models`, `registry.findDuplicates`, `registry.create`. The
     * plugin has to declare the matching `permissions` in plugin.json, and a
     * change asks the person first. Rejects with an Error (and `code`).
     */
    host: function (name, input) {
      return new Promise(function (resolve, reject) {
        counter += 1
        var id = 'h' + counter
        pending[id] = {
          resolve: resolve,
          reject: function (error) {
            reject(error)
          },
        }
        post({ type: 'host', id: id, name: String(name), input: input || {} })
      })
    },
    /** A form field's screen: give Sheetbase the field's new value (a string). */
    setValue: function (value) {
      post({ type: 'emit', name: 'value', payload: value })
    },
    /** A report section's screen: what to freeze into the report (a title and text). */
    setSection: function (section) {
      post({ type: 'emit', name: 'section', payload: section })
    },
    /** Go to a place in Sheetbase, such as `/experiments`. Same-site paths only. */
    navigate: function (path) {
      post({ type: 'navigate', path: String(path) })
    },
    /**
     * A table cell renderer: `fn(cells, context)` gets `[{ key, value }]` and
     * returns `[{ key, svg | image | text, tone }]` (an array or a promise of
     * one). `svg` is SVG markup, `image` a `data:image/png;base64,` URL.
     */
    onRender: function (fn) {
      renderer = fn
    },
    /**
     * Show a table below this screen, drawn by Sheetbase with its own table
     * (the same look as every table in the app, in light and dark). Give it
     * `{ columns: [{ key, label, align? }], rows: [{ id, cells: { [key]: cell } }] }`
     * where a cell is `{ text, svg, image, href, shade, sort, status, link }` (`status: { label, tone }` draws the app's status dot, `link: { kind, id }` the app's record link with its peek). Call it again
     * to replace the rows; `table(null)` removes it.
     */
    table: function (spec) {
      post({ type: 'table', table: spec === undefined ? null : spec })
    },
    /** Ask for a height in pixels. Done for you as the content grows; call it to override. */
    resize: function (height) {
      post({ type: 'resize', height: Math.ceil(height) })
    },
  }

  // ---- The kit: the app's own look for the parts a screen draws itself. A
  // table, status or link in a table is better drawn by Sheetbase (see
  // `table`); these are for the rest of the screen. Styles come from the
  // --sb-* tokens, so they follow light and dark.
  var KIT_CSS =
    '.sb-select{position:relative;display:inline-block;height:30px;min-width:120px;max-width:min(100%,280px)}' +
    '.sb-select select{appearance:none;-webkit-appearance:none;width:100%;height:100%;box-sizing:border-box;' +
    'padding:0 26px 0 8px;font:inherit;font-size:13px;color:var(--sb-fg);background:var(--sb-surface);' +
    'border:1px solid var(--sb-border);border-radius:6px;cursor:pointer;margin:0}' +
    '.sb-select select:focus-visible{outline:2px solid var(--sb-focus,var(--sb-primary));outline-offset:1px}' +
    '.sb-select select:disabled{cursor:default;background:var(--sb-surface-disabled,transparent);color:var(--sb-muted)}' +
    '.sb-select::after{content:"";position:absolute;right:9px;top:50%;width:5px;height:5px;margin-top:-4px;' +
    'border:solid var(--sb-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}' +
    '.sb-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--sb-muted)}' +
    '.sb-button{font:inherit;font-size:13px;height:30px;padding:0 12px;border-radius:6px;cursor:pointer;' +
    'border:1px solid var(--sb-border);background:var(--sb-surface);color:var(--sb-fg)}' +
    '.sb-button:disabled{opacity:.5;cursor:default}' +
    '.sb-segment{display:inline-flex;gap:2px;box-sizing:border-box;height:30px;padding:2px;border-radius:6px;' +
    'border:1px solid var(--sb-border);background:var(--sb-surface-muted,transparent)}' +
    '.sb-segment button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:24px;padding:0 10px;' +
    'border-radius:4px;font-size:12px;font-weight:500;color:var(--sb-muted);cursor:pointer}' +
    '.sb-segment button:hover{color:var(--sb-fg)}' +
    '.sb-segment button[aria-checked=true]{background:var(--sb-surface);color:var(--sb-fg);box-shadow:0 0 0 1px var(--sb-border)}' +
    '.sb-segment button:focus-visible{outline:2px solid var(--sb-focus,var(--sb-primary));outline-offset:1px}' +
    '.sb-button.sb-primary{background:var(--sb-primary);color:var(--sb-primary-fg);border-color:transparent}' +
    '.sb-status{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}' +
    '.sb-dot{display:inline-block;width:10px;height:10px;box-sizing:border-box;border-radius:50%;flex:none;' +
    'border:1.6px solid currentColor;background:transparent}' +
    '.sb-dot.sb-solid{background:currentColor}' +
    '.sb-dot.sb-half{background:conic-gradient(currentColor 0 50%,transparent 0)}' +
    '.sb-dot.sb-three{background:conic-gradient(currentColor 0 75%,transparent 0)}' +
    '.sb-dot.sb-dashed{border-style:dashed}' +
    '.sb-dot.sb-dotted{border-style:dotted}' +
    '.sb-link{color:var(--sb-link,var(--sb-primary));text-decoration:none;cursor:pointer;background:none;border:0;padding:0;font:inherit}' +
    '.sb-link:hover{text-decoration:underline}' +
    '.sb-link.sb-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}'

  // tone -> [colour token, shape]. The same dots the app's Status draws.
  var DOTS = {
    draft: ['--sb-neutral-dot', ''],
    progress: ['--sb-link', 'sb-half'],
    review: ['--sb-review', 'sb-three'],
    warn: ['--sb-warning', 'sb-dashed'],
    ok: ['--sb-success', 'sb-solid'],
    bad: ['--sb-danger', 'sb-solid'],
    stored: ['--sb-muted', 'sb-solid'],
    none: ['--sb-neutral-dot', 'sb-dotted'],
    // Used before the status ladder; draws as the dot that replaced it.
    unplaced: ['--sb-warning', 'sb-dashed'],
    analysis: ['--sb-analysis', 'sb-solid'],
    lab: ['--sb-lab', 'sb-solid'],
  }

  function el(tag, className, text) {
    var node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  var ui = {
    /**
     * A dropdown in the app's look. `options` is `[{ value, label }]` (or plain
     * strings). Returns the wrapper element; read the choice with `.value`,
     * set it with `setOptions`. `onChange(value)` runs when the person picks.
     */
    select: function (options) {
      var o = options || {}
      var wrap = el('span', 'sb-select')
      var native = el('select')
      if (o.label) native.setAttribute('aria-label', o.label)
      if (o.disabled) native.disabled = true
      wrap.appendChild(native)
      function setOptions(list, keep) {
        var current = keep === false ? '' : native.value
        native.textContent = ''
        ;(list || []).forEach(function (item) {
          var option = el('option')
          var value = typeof item === 'string' ? item : item.value
          option.value = value
          option.textContent = typeof item === 'string' ? item : item.label
          native.appendChild(option)
        })
        native.value = current
        if (native.value !== current && native.options.length) native.selectedIndex = 0
      }
      setOptions(o.options)
      if (o.value !== undefined) native.value = o.value
      if (typeof o.onChange === 'function') {
        native.addEventListener('change', function () {
          o.onChange(native.value)
        })
      }
      Object.defineProperty(wrap, 'value', {
        get: function () {
          return native.value
        },
        set: function (v) {
          native.value = v
        },
      })
      wrap.setOptions = setOptions
      return wrap
    },
    /** A label above a control: `field('Registry', ui.select(...))`. */
    field: function (label, control) {
      var wrap = el('label', 'sb-field')
      wrap.appendChild(el('span', '', label))
      wrap.appendChild(control)
      return wrap
    },
    /**
     * A switch between two or three choices that are all worth seeing at once.
     * Same options as `select`; read the choice with `.value`. Arrow keys move
     * between the choices.
     */
    segment: function (options) {
      var o = options || {}
      var wrap = el('span', 'sb-segment')
      var chosen = ''
      wrap.setAttribute('role', 'radiogroup')
      if (o.label) wrap.setAttribute('aria-label', o.label)
      function choose(value, byPerson) {
        chosen = value
        Array.prototype.forEach.call(wrap.children, function (item) {
          var on = item.getAttribute('data-value') === value
          item.setAttribute('aria-checked', String(on))
          item.tabIndex = on ? 0 : -1
          if (on && byPerson) item.focus()
        })
        if (byPerson && typeof o.onChange === 'function') o.onChange(value)
      }
      ;(o.options || []).forEach(function (item) {
        var value = typeof item === 'string' ? item : item.value
        var b = el('button', '', typeof item === 'string' ? item : item.label)
        b.type = 'button'
        b.setAttribute('role', 'radio')
        b.setAttribute('data-value', value)
        b.addEventListener('click', function () {
          if (value !== chosen) choose(value, true)
        })
        wrap.appendChild(b)
      })
      wrap.addEventListener('keydown', function (event) {
        var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        var items = Array.prototype.slice.call(wrap.children)
        var at = items.findIndex(function (item) {
          return item.getAttribute('data-value') === chosen
        })
        var next = items[(at + step + items.length) % items.length]
        if (next) choose(next.getAttribute('data-value'), true)
      })
      var first = wrap.children[0]
      choose(o.value !== undefined ? o.value : first ? first.getAttribute('data-value') : '')
      Object.defineProperty(wrap, 'value', {
        get: function () {
          return chosen
        },
        set: function (v) {
          choose(v)
        },
      })
      return wrap
    },
    /** A button. `primary: true` for the one main action on the screen. */
    button: function (label, options) {
      var o = options || {}
      var b = el('button', 'sb-button' + (o.primary ? ' sb-primary' : ''), label)
      b.type = 'button'
      if (typeof o.onClick === 'function') b.addEventListener('click', o.onClick)
      return b
    },
    /**
     * Turn `<span data-sb-button="Label" data-primary id="x" hidden></span>`
     * placeholders under `root` into kit buttons, keeping `id` and `hidden`.
     * For screens that write their markup as one template string.
     */
    buttons: function (root) {
      var made = []
      ;(root || document).querySelectorAll('[data-sb-button]').forEach(function (holder) {
        var b = ui.button(holder.getAttribute('data-sb-button') || '', {
          primary: holder.hasAttribute('data-primary'),
        })
        if (holder.id) b.id = holder.id
        if (holder.hidden) b.hidden = true
        holder.replaceWith(b)
        made.push(b)
      })
      return made
    },
    /** A status with its dot: tone is progress, review, ok, warn, bad, draft, stored, none, unplaced, analysis or lab. */
    status: function (label, tone) {
      var spec = DOTS[tone] || DOTS.none
      var wrap = el('span', 'sb-status')
      var dot = el('span', 'sb-dot ' + spec[1])
      dot.setAttribute('aria-hidden', 'true')
      dot.style.color = 'var(' + spec[0] + ')'
      wrap.appendChild(dot)
      wrap.appendChild(document.createTextNode(label))
      return wrap
    },
    /** A link to a place in Sheetbase (a same-site path such as `/records/<id>`). */
    link: function (label, path, options) {
      var a = el('a', 'sb-link' + (options && options.mono === false ? '' : ' sb-mono'), label)
      a.href = path
      a.addEventListener('click', function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        api.navigate(path)
      })
      return a
    },
  }
  api.ui = ui
  ;(function addKitStyles() {
    if (typeof document.createElement !== 'function') return
    var style = document.createElement('style')
    style.id = 'sheetbase-kit'
    style.textContent = KIT_CSS
    ;(document.head || document.documentElement).appendChild(style)
  })()
  window.sheetbase = api

  // Code that expects fetch gets the proxied door for /operations/<id>; data:
  // and blob: addresses still go to the browser, anything else is refused by
  // the frame's policy.
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null
  window.fetch = function (url, init) {
    var raw = String(url && url.url ? url.url : url)
    var path = raw
    try {
      var parsed = new URL(raw, 'https://plugin.invalid')
      if (/^(data|blob):/i.test(raw) && nativeFetch) return nativeFetch(url, init)
      path = parsed.pathname
    } catch (e) {
      /* not a URL */
    }
    if (/^\/operations\/|^sheetbase:/.test(path) || /^sheetbase:/.test(raw)) return api.fetch(path, init)
    return nativeFetch ? nativeFetch(url, init) : Promise.reject(new TypeError('Failed to fetch'))
  }

  // A call that was refused (a missing permission, a decline, a failed
  // operation) rejects its promise. A screen that does not handle that would
  // sit on "Loading…" for ever, so say what happened in the page itself, in
  // the same words the rejection carries, and tell Sheetbase too.
  function showProblem(reason) {
    var message =
      reason && reason.message ? String(reason.message) : typeof reason === 'string' ? reason : 'Something went wrong.'
    var banner = document.getElementById('sheetbase-problem')
    if (!banner && document.body) {
      banner = document.createElement('div')
      banner.id = 'sheetbase-problem'
      banner.setAttribute('role', 'alert')
      banner.style.cssText =
        'margin:8px;padding:8px 12px;border-radius:6px;font:13px/1.4 system-ui,sans-serif;' +
        'border:1px solid var(--sb-danger,#b42318);color:var(--sb-danger,#b42318);background:transparent'
      document.body.insertBefore(banner, document.body.firstChild)
    }
    if (banner) banner.textContent = message
    post({ type: 'notify', text: message, tone: 'danger' })
  }
  window.addEventListener('unhandledrejection', function (event) {
    showProblem(event.reason)
  })
  window.addEventListener('error', function (event) {
    showProblem(event.error || event.message)
  })

  function reportHeight() {
    post({
      type: 'resize',
      height: Math.ceil(document.documentElement.getBoundingClientRect().height),
    })
  }
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(reportHeight).observe(document.documentElement)
  }
  window.addEventListener('load', function () {
    reportHeight()
    post({ type: 'ready' })
  })
})()
