/* Subscription picker wizard.
 *
 * Reads window.WIZARD_DATA (written by scripts/make_wizard.py) and renders a
 * live-filtered, sortable list of subscriptions. All numbers come from the
 * payload; this file only filters, sorts and formats them.
 */
(function () {
  'use strict';

  var DATA = window.WIZARD_DATA;
  /* Convert every capacity in the payload from benchmark requests to tokens
     ONCE, here. The payload stores requests (the comparable unit); every
     display below wants tokens. Doing it at load means no display site can
     forget the 61k-token profile - the bug this replaces was three display
     sites each needing their own multiply and two of them missing it. */
  (function () {
    var perRequest = DATA.benchmarkRequestTokens;
    DATA.plans.forEach(function (plan) {
      if (plan.capacity !== null && plan.capacity !== undefined) {
        plan.capacity = plan.capacity * perRequest;
      }
      plan.models.forEach(function (model) {
        if (model.capacity !== null && model.capacity !== undefined) {
          model.capacity = model.capacity * perRequest;
        }
      });
    });
  })();
  var TIER_RANK = { frontier: 4, strong: 3, capable: 2, budget: 1, unranked: 0 };
  var TIER_LABEL = {
    frontier: 'Frontier', strong: 'Strong', capable: 'Capable',
    budget: 'Budget', unranked: 'Unscored'
  };
  var BASIS_LABEL = {
    published_request: 'published request quota',
    published_model_estimate: 'published per-model usage estimate',
    published_range_lower_bound: 'lower end of the published usage range',
    benchmark_tokens: 'token allowance, converted',
    benchmark_credits: 'credit allowance, converted at peak prices',
    benchmark_request: 'approximate published usage',
    credit_allowance: 'credit allowance, converted',
    variable_usage: 'variable usage, no fixed count',
    variable_compute: 'metered compute budget',
    energy: 'energy allowance',
    concurrency: 'concurrency limit only',
    unlimited_usage: 'unlimited requests',
    none: 'no published capacity'
  };

  var BUDGETS = [
    { value: 0, label: 'Free' }, { value: 10, label: '$10' },
    { value: 20, label: '$20' }, { value: 50, label: '$50' },
    { value: 100, label: '$100' }, { value: null, label: 'Any' }
  ];
  var STRENGTHS = [
    { value: null, label: 'Any' },
    { value: 'capable', label: 'Capable tier' },
    { value: 'strong', label: 'Strong tier' },
    { value: 'frontier', label: 'Frontier tier' }
  ];
  /* Capacity filters compare against the token figure the page displays:
     1k benchmark requests is 61M tokens. */
  var CAPACITIES = [
    { value: null, label: 'Any' }, { value: 1000 * 61000, label: '\u2265 60M' },
    { value: 5000 * 61000, label: '\u2265 300M' }, { value: 20000 * 61000, label: '\u2265 1.2B' }
  ];
  var SORTS = [
    { value: 'overall', label: 'Best overall (value \u00d7 strength)', metric: 'overall' },
    { value: 'value', label: 'Best value (tokens per $)', metric: 'value' },
    { value: 'capacity', label: 'Most capacity (tokens per month)', metric: 'capacity' },
    { value: 'strength', label: 'Strongest models', metric: 'strength' },
    { value: 'price', label: 'Cheapest', metric: 'price' }
  ];
  var MAX_MODEL_CHIPS = 6;

  /* Name of the score the strength filter and the strength sort use. */
  function strengthName() {
    var prof = profile();
    if (prof.length > 1) return 'benchmark mean';
    return categoryWord(prof[0]);
  }

  /* Short word for the active benchmark category, used in sentences:
     "no coding benchmark", "best reasoning score". */
  function strengthLabel() {
    if (state.categories.length > 1) return 'benchmark';
    if (!state.categories.length) return 'generic';
    return categoryById(state.categories[0]).label.split(' &')[0].toLowerCase();
  }

  function categoryWord(cat) {
    if (cat.id === 'coding') return 'coding index';
    return cat.label.split(' &')[0].toLowerCase() + ' score';
  }

  /* "no coding benchmark" / "no benchmark in the selected categories" */
  function missingScore(kind) {
    if (state.categories.length > 1) {
      return kind === 'benchmark'
        ? 'no benchmark in the selected categories'
        : 'no score in the selected categories';
    }
    return 'no ' + strengthLabel() + ' ' + kind;
  }

  function metricLabel(metric) {
    if (metric === 'strength') return strengthLabel() + ' score';
    return METRIC_LABEL[metric];
  }

  var METRIC_LABEL = {
    overall: 'combined score',
    value: 'tokens per $1',
    capacity: 'tokens per month',
    price: 'monthly price'
  };

  var FAMILY_LABEL = {};
  var FAMILY_LABEL_ORDER = [];
  DATA.families.forEach(function (f) {
    FAMILY_LABEL[f.id] = f.label;
    FAMILY_LABEL_ORDER.push(f.id);
  });

  var state = {
    categories: [],
    budget: null,
    families: [],
    picked: [],
    excluded: [],
    strength: null,
    flashOnly: false,
    minCapacity: null,
    publishedOnly: false,
    sort: 'overall'
  };
  var expanded = {};
  var el = {};

  /* ---------------- formatting ---------------- */

  function esc(value) {
    return String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtInt(n) {
    return n === null || n === undefined ? '\u2014'
      : Math.round(n).toLocaleString('en-US');
  }

  function fmtMoney(n) {
    if (n === 0) return '$0';
    return '$' + (Number.isInteger(n) ? n : n.toFixed(2));
  }

  function fmtNumber(n) {
    if (n === null || n === undefined) return '\u2014';
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  function familyLabel(id) {
    return FAMILY_LABEL[id] || 'Other';
  }

  /* ---------------- benchmark categories ----------------
   * The wizard judges model strength in the benchmark categories the user
   * picks. With none picked it uses the generic score (the mean of a model's
   * category scores). A model's score in a selection is the mean of its
   * scores in those categories; a category it has no score for is skipped,
   * never counted as zero. */

  function categoryById(id) {
    if (id === DATA.generic.id) return DATA.generic;
    for (var i = 0; i < DATA.categories.length; i++) {
      if (DATA.categories[i].id === id) return DATA.categories[i];
    }
    return null;
  }

  /* The categories the strength floor, the score displays and the strength
   * sort use right now. */
  function profile() {
    var picked = state.categories.map(categoryById).filter(Boolean);
    return picked.length ? picked : [DATA.generic];
  }

  function scoreFromZ(z) {
    var scale = DATA.scale;
    return Math.max(0, Math.min(100, scale.mean + scale.step * z));
  }

  /* A model's score in the active selection. One category uses its own
   * score (the coding index for coding). Several categories average the
   * standard scores, so the coding index is comparable with the standardised
   * categories, and discount a model that is missing some of the selected
   * categories: without that a model with only a coding score became its own
   * mean in a Coding + Knowledge selection. */
  function modelScore(model, prof) {
    prof = prof || profile();
    if (prof.length === 1) {
      return model.scores ? model.scores[prof[0].id] : null;
    }
    var zs = [];
    prof.forEach(function (cat) {
      var z = model.z ? model.z[cat.id] : null;
      if (z !== null && z !== undefined) zs.push(z);
    });
    if (!zs.length) return null;
    var total = 0;
    zs.forEach(function (z) { total += z; });
    var mean = total / zs.length;
    var coverage = Math.sqrt(zs.length / prof.length);
    return scoreFromZ(mean * coverage);
  }

  function modelTier(model, prof) {
    prof = prof || profile();
    var best = 'unranked';
    prof.forEach(function (cat) {
      var tier = (model.tiers && model.tiers[cat.id]) || 'unranked';
      if (TIER_RANK[tier] > TIER_RANK[best]) best = tier;
    });
    return best;
  }

  function isFlashNamed(model) {
    return model.name.toLowerCase().indexOf(DATA.flash.name_contains) !== -1;
  }

  /* Strong flash: flash-named AND the strong tier in the active profile. */
  function isStrongFlash(model, prof) {
    return isFlashNamed(model) &&
      TIER_RANK[modelTier(model, prof)] >= TIER_RANK.strong;
  }

  /* ---------------- state <-> url hash ---------------- */

  function decodeNames(raw) {
    return raw.split(',').map(function (name) {
      try { return decodeURIComponent(name); } catch (error) { return name; }
    }).filter(Boolean);
  }

  function readHash() {
    var raw = location.hash.replace(/^#/, '');
    if (!raw) return;
    raw.split('&').forEach(function (pair) {
      var bits = pair.split('=');
      var key = decodeURIComponent(bits[0] || '');
      var val = decodeURIComponent(bits[1] || '');
      if (key === 'b' && val) state.categories = val.split(',').filter(Boolean);
      if (key === 'c') state.budget = val === '' ? null : Number(val);
      if (key === 'f' && val) state.families = val.split(',').filter(Boolean);
      if (key === 'i' && val) state.picked = decodeNames(val);
      if (key === 'x' && val) state.excluded = decodeNames(val);
      if (key === 's' && val) state.strength = val;
      if (key === 'fl') state.flashOnly = val === '1';
      if (key === 'm') state.minCapacity = val === '' ? null : Number(val);
      if (key === 'p') state.publishedOnly = val === '1';
      if (key === 'o' && val) state.sort = val;
    });
  }

  function writeHash() {
    var parts = [];
    if (state.categories.length) parts.push('b=' + state.categories.join(','));
    if (state.budget !== null) parts.push('c=' + state.budget);
    if (state.families.length) parts.push('f=' + state.families.join(','));
    if (state.picked.length) {
      parts.push('i=' + state.picked.map(encodeURIComponent).join(','));
    }
    if (state.excluded.length) {
      parts.push('x=' + state.excluded.map(encodeURIComponent).join(','));
    }
    if (state.strength) parts.push('s=' + state.strength);
    if (state.flashOnly) parts.push('fl=1');
    if (state.minCapacity !== null) parts.push('m=' + state.minCapacity);
    if (state.publishedOnly) parts.push('p=1');
    if (state.sort !== 'overall') parts.push('o=' + state.sort);
    var target = location.pathname + location.search +
      (parts.length ? '#' + parts.join('&') : '');
    try {
      if (location.href !== new URL(target, location.href).href) {
        history.replaceState(null, '', target);
      }
    } catch (error) {
      /* file:// in some browsers refuses replaceState; the page still works */
    }
  }

  /* ---------------- controls ---------------- */

  function chip(label, pressed, onClick, count) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    button.innerHTML = esc(label) + (count === undefined ? ''
      : '<span class="chip-count">' + count + '</span>');
    button.addEventListener('click', onClick);
    return button;
  }

  function isPresetBudget(value) {
    return BUDGETS.some(function (option) { return option.value === value; });
  }

  function buildBudgetChips() {
    el.budgetChips.innerHTML = '';
    BUDGETS.forEach(function (option) {
      el.budgetChips.appendChild(chip(option.label, state.budget === option.value,
        function () {
          state.budget = state.budget === option.value ? null : option.value;
          el.budgetInput.value = '';
          refresh();
        }));
    });
  }

  /* Only called when the state changes from outside the input, so typing is
   * never overwritten mid-word. */
  function syncBudgetInput() {
    el.budgetInput.value = state.budget === null || isPresetBudget(state.budget)
      ? '' : state.budget;
  }

  /* Benchmark category chips, above the budget. "Generic" is on when no
   * category is picked; picking any number of categories is allowed. */
  function buildCategoryChips() {
    el.categoryChips.innerHTML = '';
    el.categoryChips.appendChild(chip(DATA.generic.label,
      state.categories.length === 0, function () {
        state.categories = [];
        refresh();
      }));
    DATA.categories.forEach(function (category) {
      var on = state.categories.indexOf(category.id) !== -1;
      var button = chip(category.label, on, function () {
        var index = state.categories.indexOf(category.id);
        if (index === -1) state.categories.push(category.id);
        else state.categories.splice(index, 1);
        refresh();
      });
      button.title = category.description;
      el.categoryChips.appendChild(button);
    });
    el.categoryNote.textContent = categoryNote();
  }

  function categoryNote() {
    var prof = profile();
    if (state.categories.length <= 1) {
      return prof[0].label + ': ' + prof[0].description + '.';
    }
    return 'Mean of ' + prof.map(function (cat) { return cat.label; }).join(' + ') +
      ': a model\u2019s score is the average of its scores in those categories.';
  }

  function buildFamilyChips() {
    el.familyChips.innerHTML = '';
    el.familyChips.appendChild(chip('Any', !bulkActive(), function () {
      state.families = [];
      state.picked = [];
      refresh();
    }));
    DATA.families.forEach(function (family) {
      var stateName = familyChipState(family.id);
      var button = chip(family.label, stateName === 'on', function () {
        toggleFamily(family.id);
        refresh();
      }, family.plans);
      if (stateName === 'partial') {
        button.classList.add('partial');
        button.title = 'Some of this family is in use; click to use all of it';
      }
      el.familyChips.appendChild(button);
    });
  }

  function buildStrengthChips() {
    el.strengthChips.innerHTML = '';
    STRENGTHS.forEach(function (option) {
      el.strengthChips.appendChild(chip(option.label, state.strength === option.value,
        function () {
          state.strength = state.strength === option.value ? null : option.value;
          refresh();
        }));
    });
    el.flashOnly.checked = state.flashOnly;
  }

  function buildCapacityChips() {
    el.capacityChips.innerHTML = '';
    CAPACITIES.forEach(function (option) {
      el.capacityChips.appendChild(chip(option.label,
        state.minCapacity === option.value, function () {
          state.minCapacity = state.minCapacity === option.value ? null : option.value;
          refresh();
        }));
    });
    el.publishedOnly.checked = state.publishedOnly;
  }

  function buildSortSelect() {
    el.sortSelect.innerHTML = '';
    SORTS.forEach(function (option) {
      var node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      if (option.value === state.sort) node.selected = true;
      el.sortSelect.appendChild(node);
    });
  }

  function isExcludedName(name) {
    return state.excluded.indexOf(name) !== -1;
  }

  function isExcluded(model) {
    return isExcludedName(model.name);
  }

  /* True once the user has named the models they want. Before that, every model
   * is in use. */
  function bulkActive() {
    return state.families.length > 0 || state.picked.length > 0;
  }

  /* Does the user let this model count? Family selection and individual picks
   * both allow; a left-out model always wins over both. */
  function isIncludedByUser(model) {
    if (isExcluded(model)) return false;
    if (!bulkActive()) return true;
    return state.families.indexOf(model.family) !== -1 ||
      state.picked.indexOf(model.name) !== -1;
  }

  function removeFrom(list, value) {
    var i = list.indexOf(value);
    if (i !== -1) list.splice(i, 1);
  }

  function addTo(list, value) {
    if (list.indexOf(value) === -1) list.push(value);
  }

  /* Put a model into use: undo any exclusion, and name it directly when its
   * family is not selected. */
  function includeModel(name) {
    removeFrom(state.excluded, name);
    var model = modelByName(name);
    if (model && state.families.indexOf(model.family) === -1) {
      addTo(state.picked, name);
    }
  }

  function excludeModel(name) {
    addTo(state.excluded, name);
    removeFrom(state.picked, name);
  }

  function modelByName(name) {
    for (var i = 0; i < DATA.models.length; i++) {
      if (DATA.models[i].name === name) return DATA.models[i];
    }
    return null;
  }

  /* Selecting a family selects all its models: any of them left out or named
   * individually is folded back into the family selection. A partially used
   * family fills up first, so one click never drops models the user meant to
   * keep. */
  function toggleFamily(familyId) {
    var models = DATA.models.filter(function (model) {
      return model.family === familyId;
    });
    var missing = models.filter(function (model) {
      return !isIncludedByUser(model);
    });
    if (state.families.indexOf(familyId) !== -1) {
      if (!missing.length) {
        removeFrom(state.families, familyId);
        return;
      }
      // partially used: fill it up rather than switch it off
    } else {
      addTo(state.families, familyId);
    }
    models.forEach(function (model) {
      removeFrom(state.excluded, model.name);
      removeFrom(state.picked, model.name);
    });
  }

  function familyChipState(familyId) {
    // With no family or model picks at all, every model is in use and the Any
    // chip carries that state, so no family chip claims a restriction.
    if (!bulkActive()) return 'off';
    var inFamily = DATA.models.filter(function (model) {
      return model.family === familyId;
    });
    var used = inFamily.filter(isIncludedByUser).length;
    if (state.families.indexOf(familyId) !== -1) {
      return used === inFamily.length ? 'on' : 'partial';
    }
    return used === 0 ? 'off' : 'partial';
  }

  function modelPickHtml(model, mode) {
    var out = isExcluded(model);
    var value = modelScore(model);
    var score = value !== null ? value.toFixed(1) : 'no score';
    var title = model.plans + ' plan' + (model.plans === 1 ? '' : 's') +
      ' offer this model; output $' +
      (model.outputPrice === null ? '?' : model.outputPrice) + '/Mtok' +
      (out ? ' \u00b7 left out; click to put it back'
        : ' \u00b7 click to leave it out');
    return '<button type="button" class="model-pick' + (mode === 'leave' ? ' out' : '') +
      '" data-model="' + esc(model.name) + '" data-mode="' + mode + '"' +
      ' aria-pressed="' + (mode === 'leave' ? 'true' : 'false') + '"' +
      ' title="' + esc(title) + '">' +
      '<b>' + esc(model.name) + '</b>' +
      '<span>' + esc(mode === 'leave'
        ? (FAMILY_LABEL[model.family] || 'Other') : score) + '</span></button>';
  }

  function groupHtml(models) {
    var groups = {};
    var order = [];
    models.forEach(function (model) {
      if (!groups[model.family]) { groups[model.family] = []; order.push(model.family); }
      groups[model.family].push(model);
    });
    order.sort(function (a, b) {
      var ia = FAMILY_LABEL_ORDER.indexOf(a);
      var ib = FAMILY_LABEL_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    return order.map(function (family) {
      return '<div class="model-group"><h4>' + esc(FAMILY_LABEL[family] || 'Other') +
        '</h4><div class="chips">' + groups[family].map(function (model) {
          return modelPickHtml(model, 'use');
        }).join('') + '</div></div>';
    }).join('');
  }

  /* Two lists, one state: the models in use on top, the models you took out
   * below. A click moves a model from one list to the other. */
  function buildModelPickers() {
    var term = el.useSearch.value.trim().toLowerCase();
    var inUse = DATA.models.filter(function (model) {
      return isIncludedByUser(model) &&
        (term === '' || model.name.toLowerCase().indexOf(term) !== -1);
    });

    el.useChips.innerHTML = inUse.length
      ? groupHtml(inUse)
      : '<p class="picker-empty">No model is in use with these picks. ' +
        'Picking a family in step 3, or a model below, adds them.</p>';

    el.useCount.textContent = inUse.length + ' of ' + DATA.models.length +
      ' models in use' + (bulkActive() ? ' \u00b7 limited by your family and model picks' : '');

    var leftOut = DATA.models.filter(isExcluded);
    el.leaveChips.innerHTML = leftOut.length
      ? leftOut.map(function (model) { return modelPickHtml(model, 'leave'); }).join('')
      : '<p class="picker-empty">Nothing left out.</p>';
    el.leaveCount.textContent = leftOut.length
      ? leftOut.length + ' model' + (leftOut.length === 1 ? '' : 's') +
        ' removed from every plan'
      : 'Every model is available';
    el.leaveClear.hidden = leftOut.length === 0;
  }

  function syncControls() {
    buildCategoryChips();
    buildBudgetChips();
    buildFamilyChips();
    buildModelPickers();
    buildStrengthChips();
    fillStrengthHint();
    buildCapacityChips();
    el.sortSelect.value = state.sort;
  }

  /* Capacity is displayed in tokens per month, not requests: "requests"
     hides the 61k-token profile behind an integer. fmtInt is thousands
     separators; tokens() adds the M/B suffix. */
  function tokens(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'unknown';
    if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    return fmtInt(n);
  }

  /* ---------------- filtering ---------------- */

  function needsModelMatch() {
    return bulkActive() || Boolean(state.strength) ||
      state.flashOnly || state.excluded.length > 0;
  }

  function modelMatches(model) {
    var prof = profile();
    if (!isIncludedByUser(model)) return false;
    if (state.strength &&
        TIER_RANK[modelTier(model, prof)] < TIER_RANK[state.strength]) return false;
    if (state.flashOnly && !isStrongFlash(model, prof)) return false;
    return true;
  }

  function bestBy(list, key) {
    var best = null;
    list.forEach(function (item) {
      if (key(item) === null || key(item) === undefined) return;
      if (!best || key(item) > key(best)) best = item;
    });
    return best;
  }

  /* Free models a plan includes on top of its paid lineup (data/plans.json
     lineup_uncounted -> payload freeModels). */
  function planFreeModels(plan) {
    return plan.freeModels || [];
  }

  /* Plans that cost nothing themselves or include free models. */
  function planOffersFree(plan) {
    return plan.cost === 0 || planFreeModels(plan).length > 0;
  }

  function evaluate(plan) {
    var row = {
      plan: plan, matching: [], capacity: null, value: null,
      strength: null, tier: plan.tier, reason: null, capacityModel: plan.capacityModel,
      shared: false, supply: null
    };

    if (state.budget !== null && plan.cost > state.budget &&
        !(state.budget === 0 && planFreeModels(plan).length)) {
      row.reason = 'overBudget';
      return row;
    }
    if (state.publishedOnly && plan.estimate) {
      row.reason = 'estimated';
      return row;
    }

    if (needsModelMatch()) {
      if (!plan.models.length) { row.reason = 'lineupUnknown'; return row; }
      row.matching = plan.models.filter(modelMatches);
      if (!row.matching.length) { row.reason = 'noModel'; return row; }
      var top = bestBy(row.matching, function (m) { return m.capacity; });
      row.capacity = top ? top.capacity : null;
      // never keep the plan-level model name when it is not in the matching set
      row.capacityModel = top ? top.name : null;
      row.shared = top ? Boolean(top.sharedCapacity) : false;
      row.supply = top || null;
    } else {
      row.matching = plan.models.slice();
      row.capacity = plan.capacity;
      row.supply = plan.capacityModel
        ? plan.models.filter(function (m) { return m.name === plan.capacityModel; })[0] || null
        : null;
      row.shared = row.supply ? Boolean(row.supply.sharedCapacity) : true;
    }

    if (state.minCapacity !== null &&
        (row.capacity === null || row.capacity < state.minCapacity)) {
      row.reason = 'capacity';
      return row;
    }

    // Strength is the best score in the matching lineup under the active
    // benchmark profile (one scale, so the chips below the card agree with
    // this number). The tier badge is the best tier the lineup reaches.
    var prof = profile();
    var scored = row.matching.filter(function (m) {
      return modelScore(m, prof) !== null;
    });
    var strongest = bestBy(scored, function (m) { return modelScore(m, prof); });
    row.strength = strongest ? modelScore(strongest, prof) : null;
    row.strengthModel = strongest ? strongest.name : null;
    var topTier = bestBy(row.matching, function (m) {
      return TIER_RANK[modelTier(m, prof)];
    });
    row.tier = topTier ? modelTier(topTier, prof) : plan.tier;

    if (row.capacity !== null) {
      // capacity is already tokens here, so value is tokens per $1 directly
      row.value = plan.cost > 0 ? row.capacity / plan.cost : Number.POSITIVE_INFINITY;
    }
    return row;
  }

  /* ---------------- sorting ---------------- */

  function sortOption() {
    var found = SORTS[0];
    SORTS.forEach(function (option) { if (option.value === state.sort) found = option; });
    return found;
  }

  function metricOf(row, metric) {
    if (metric === 'price') return row.plan.cost;
    if (metric === 'capacity') return row.capacity;
    if (metric === 'strength') return row.strength;
    if (metric === 'value') return row.value;
    if (metric === 'overall') return row.overall;
    return null;
  }

  function isRankable(row, metric) {
    if (metric === 'overall') return row.value !== null && row.strength !== null;
    return metricOf(row, metric) !== null;
  }

  function overallScores(rows) {
    var maxValue = 0;
    var maxStrength = 0;
    rows.forEach(function (row) {
      if (isFinite(row.value) && row.value > maxValue) maxValue = row.value;
      if (row.strength > maxStrength) maxStrength = row.strength;
    });
    rows.forEach(function (row) {
      var value = isFinite(row.value) ? row.value / (maxValue || 1) : 1;
      var strength = row.strength / (maxStrength || 1);
      row.overall = Math.sqrt(value * strength);
    });
  }

  /* Two plans selling nearly the same rate are the same deal, so the cheaper
   * one goes first. Without this the $30 and $90 tiers of one rate outrank the
   * $9 tier on a rounding difference. Requests-per-dollar uses the reports'
   * 50-cent rule: a better rate only wins if it saves at least $0.50 a month
   * at the cheaper plan's price. The combined score is not a dollar rate, so
   * it uses a 1% relative window instead. Same bubble pass as make_reports.py. */
  function isNearTie(above, below, getter, dollarRule) {
    var high = getter(above);
    var low = getter(below);
    if (!isFinite(high) || !isFinite(low) || !high || !low) return false;
    if (dollarRule) return below.plan.cost * (1 - low / high) < 0.5;
    return low / high >= 0.99;
  }

  function promoteCheaperTies(rows, getter, dollarRule) {
    var swapped = true;
    var passes = 0;
    while (swapped && passes++ < 200) {
      swapped = false;
      for (var i = 0; i < rows.length - 1; i++) {
        var above = rows[i];
        var below = rows[i + 1];
        if (below.plan.cost < above.plan.cost &&
            isNearTie(above, below, getter, dollarRule)) {
          rows[i] = below;
          rows[i + 1] = above;
          swapped = true;
        }
      }
    }
  }

  function sortRows(rows, metric) {
    if (metric === 'overall') overallScores(rows);
    rows.sort(function (a, b) {
      if (metric === 'price') {
        return a.plan.cost - b.plan.cost || (b.capacity || 0) - (a.capacity || 0);
      }
      // Equal metric values: the cheaper plan first, then the larger allowance.
      // The last key matters for free plans, which all have an infinite rate.
      return (metricOf(b, metric) - metricOf(a, metric)) ||
        (a.plan.cost - b.plan.cost) ||
        ((b.capacity || 0) - (a.capacity || 0));
    });
    if (metric === 'value' || metric === 'overall') {
      promoteCheaperTies(rows, function (row) { return metricOf(row, metric); },
        metric === 'value');
    }
    return rows;
  }

  function notRankedReason(row, metric) {
    var missing = missingScore('benchmark') + ' for its models';
    if (metric === 'overall') {
      if (row.strength === null) return missing;
      if (row.value === null) return 'no published or convertible capacity';
    }
    if (metric === 'strength') return missing;
    if (metric === 'capacity') return 'no published or convertible capacity';
    if (metric === 'value') {
      return row.capacity === null
        ? 'no published or convertible capacity'
        : 'costs nothing, so tokens per dollar does not apply';
    }
    return 'not comparable';
  }

  /* ---------------- rendering ---------------- */

  /* Free models are shown by name so a Free-budget card says what is
     actually free on a paid plan. */
  function freeModelsHtml(row) {
    var names = planFreeModels(row.plan);
    if (!names.length) return '';
    return '<div class="models free-models"><span class="free-label">Free models:</span>' +
      names.map(function (name) {
        return '<span class="free-model">' + esc(name) + '</span>';
      }).join('') + '</div>';
  }

  function modelChipsHtml(row) {
    var prof = profile();
    var list = row.matching.slice().sort(function (a, b) {
      var scoreA = modelScore(a, prof);
      var scoreB = modelScore(b, prof);
      return ((scoreB === null ? -1 : scoreB) - (scoreA === null ? -1 : scoreA)) ||
        ((b.capacity || 0) - (a.capacity || 0));
    });
    var showAll = expanded[row.plan.name];
    var shown = showAll ? list : list.slice(0, MAX_MODEL_CHIPS);
    var html = shown.map(function (model) {
      var matched = modelMatches(model);
      var value = modelScore(model, prof);
      var score = value !== null ? value.toFixed(1) : null;
      var bits = ['<b>' + esc(model.name) + '</b>'];
      bits.push(score || 'no score');
      if (model.capacity && !model.sharedCapacity) bits.push(tokens(model.capacity) + '/mo');
      var isSupply = !model.sharedCapacity && model.name === row.capacityModel;
      return '<span class="model' + (matched ? ' match' : '') +
        (isStrongFlash(model, prof) ? ' flash' : '') + (isSupply ? ' supply' : '') +
        (score ? '' : ' unscored') + '" title="' +
        esc(familyLabel(model.family) + ' \u00b7 ' + TIER_LABEL[modelTier(model, prof)] +
          (model.outputPrice !== null ? ' \u00b7 output $' + model.outputPrice + '/Mtok' : '') +
          (model.capacity ? ' \u00b7 ' + tokens(model.capacity) + '/mo' : '') +
          (isSupply ? ' \u00b7 this model supplies the allowance' : '')) +
        '">' + bits.join(' \u00b7 ') + '</span>';
    }).join('');

    if (list.length > MAX_MODEL_CHIPS) {
      html += '<button type="button" class="more-models" data-plan="' +
        esc(row.plan.name) + '">' +
        (showAll ? 'show fewer' : '+' + (list.length - MAX_MODEL_CHIPS) + ' more') +
        '</button>';
    }
    return html;
  }

  function capacityLabel(row) {
    var plan = row.plan;
    if (row.capacity === null) return 'no capacity published';
    if (row.shared) return 'shared by every model on the plan';
    if (row.capacityModel) return 'on ' + row.capacityModel;
    return BASIS_LABEL[plan.quotaBasis] || 'capacity';
  }

  function metricsHtml(row) {
    var plan = row.plan;
    var metrics = [];
    if (plan.cost === 0) {
      metrics.push({ value: 'free', label: 'no monthly fee' });
    } else {
      metrics.push({
        value: row.value === null || !isFinite(row.value) ? '\u2014'
          : tokens(row.value),
        label: 'tokens per $1'
      });
    }
    metrics.push({
      value: row.capacity === null ? 'unknown' : tokens(row.capacity),
      label: capacityLabel(row)
    });
    metrics.push({
      value: row.strength === null ? 'unscored' : fmtNumber(row.strength),
      label: row.strengthModel
        ? 'best ' + strengthName() + ' \u00b7 ' + row.strengthModel
        : missingScore('benchmark')
    });
    return metrics.map(function (metric) {
      return '<div class="metric"><b>' + esc(metric.value) + '</b><span>' +
        esc(metric.label) + '</span></div>';
    }).join('');
  }

  /* The value of the metric being sorted on, formatted for a sentence. */
  function fmtMetric(row, metric) {
    var value = metricOf(row, metric);
    if (value === null || value === undefined) return 'no value';
    if (metric === 'price') return fmtMoney(value) + ' a month';
    if (metric === 'overall') {
      return isFinite(value) ? value.toFixed(2) + ' ' + METRIC_LABEL.overall : 'no score';
    }
    if (metric === 'strength') return fmtNumber(value) + ' ' + metricLabel(metric);
    if (value === Number.POSITIVE_INFINITY) {
      return 'free' + (row.capacity === null ? ''
        : ', ' + tokens(row.capacity) + ' a month');
    }
    if (metric === 'capacity') return tokens(value);
    if (metric === 'value') return tokens(value);
    return fmtInt(value) + ' ' + metricLabel(metric);
  }

  /* Just the number, for a two-value comparison that states the unit once. */
  function bareMetric(row, metric) {
    var value = metricOf(row, metric);
    if (value === null || value === undefined) return 'none';
    if (metric === 'price') return fmtMoney(value);
    if (metric === 'overall') return isFinite(value) ? value.toFixed(2) : 'none';
    if (metric === 'strength') return fmtNumber(value);
    if (value === Number.POSITIVE_INFINITY) return 'unlimited';
    if (metric === 'value') return tokens(value);
    return fmtInt(value);
  }

  /* A pair of capacity figures, used when price or a free tier decided. */
  function capacityPhrase(winner, loser) {
    var mine = winner.capacity === null ? null : tokens(winner.capacity);
    var theirs = loser.capacity === null ? null : tokens(loser.capacity);
    if (mine === null && theirs === null) return 'no published capacity either way';
    if (mine === null) return 'no published capacity';
    if (theirs === null) return mine + ' tokens against no published capacity';
    return mine + ' tokens against ' + theirs + ' tokens a month';

  }

  function metricGetter(metric) {
    return function (row) { return metricOf(row, metric); };
  }

  /* Why the winner sits above the loser, in the terms of the active sort. */
  function gapPhrase(winner, loser, metric) {
    var mine = metricOf(winner, metric);
    var theirs = metricOf(loser, metric);

    if (metric === 'price') {
      var diff = loser.plan.cost - winner.plan.cost;
      if (diff !== 0) return fmtMoney(diff) + ' more a month';
      // same price, so capacity decided
      return 'the same price; ' + capacityPhrase(winner, loser);
    }

    // Free plans have no finite requests-per-dollar, so capacity decides.
    if (metric === 'value' && (!isFinite(mine) || !isFinite(theirs))) {
      if (winner.plan.cost === 0 && loser.plan.cost === 0) {
        return 'both free; ' + capacityPhrase(winner, loser);
      }
      return capacityPhrase(winner, loser);
    }

    // Equal, or within the same-deal window: price decided, so say that.
    var tie = isFinite(mine) && isFinite(theirs) &&
      (mine === theirs ||
        ((metric === 'value' || metric === 'overall') &&
          isNearTie(winner, loser, metricGetter(metric), metric === 'value')));
    if (tie) {
      if (winner.plan.cost === loser.plan.cost) {
        return 'the same ' + metricLabel(metric) + '; ' +
          capacityPhrase(winner, loser);
      }
      return 'the same ' + metricLabel(metric) + '; ' +
        fmtMoney(winner.plan.cost) + ' instead of ' + fmtMoney(loser.plan.cost) +
        ' a month';
    }
    return bareMetric(winner, metric) + ' vs ' + bareMetric(loser, metric) +
      ' ' + metricLabel(metric);
  }

  /* Why this plan holds this position: the number the sort used, what it is
   * just ahead of and what it is just behind. Neighbours only, so the reason
   * is specific instead of "it scored well". */
  function positionWhyHtml(row, index, ranked, metric) {
    var head = (index === 0 ? 'Best of ' + ranked.length : '#' + (index + 1) +
      ' of ' + ranked.length) + ' \u00b7 ' + fmtMetric(row, metric);
    var above = ranked[index - 1];
    var below = ranked[index + 1];
    var clauses = [];
    if (above) {
      clauses.push('behind ' + above.plan.name + ' (' +
        gapPhrase(above, row, metric) + ')');
    }
    if (below) {
      clauses.push('ahead of ' + below.plan.name + ' (' +
        gapPhrase(row, below, metric) + ')');
    }
    return '<p class="position-why"><b>' + esc(head) + '</b>' +
      (clauses.length ? ' \u2014 ' + esc(clauses.join('; ')) + '.' : '.') + '</p>';
  }

  /* Where the two headline numbers come from. Without this a re-sort after a
   * filter change looks arbitrary: the model that carried the allowance is gone.
   */
  function provenanceHtml(row) {
    var supply = row.shared ? null : row.capacityModel;
    var parts = [];
    if (supply) parts.push('allowance on <b>' + esc(supply) + '</b>');
    else if (row.shared && row.capacity !== null) {
      parts.push('allowance is a quota shared by the whole plan');
    }
    if (row.strengthModel) {
      parts.push('best ' + strengthLabel() + ' on <b>' +
        esc(row.strengthModel) + '</b>');
    }
    if (!parts.length) return '';
    return '<p class="rank-why">Numbers come from: ' + parts.join('; ') + '.</p>';
  }

  /* A plan can get its allowance from a model that has no benchmark score in
   * the active categories. Say so, because then the headline number is not a
   * benchmark number. */
  function unscoredSupplyWarning(row) {
    if (!row.supply || row.shared || modelScore(row.supply) !== null) return '';
    var line = 'The allowance comes from ' + row.supply.name +
      ', which has ' + missingScore('score');
    if (state.strength === null) {
      line += '. Raise the strength floor to keep such models out of the count';
    }
    return '<p class="caveat">' + esc(line) + '.</p>';
  }

  /* Numbers on one row can come from two different models. Name them so the
   * row never implies a single model gives both. */
  function splitModelNoteHtml(row) {
    if (row.shared || !row.capacityModel || !row.strengthModel) return '';
    if (row.capacityModel === row.strengthModel) return '';
    return '<p class="caveat">Allowance and best ' + strengthLabel() +
      ' come from different models: no single model here gives both.</p>';
  }

  function planBadgesHtml(row) {
    var plan = row.plan;
    var badges = [];
    if (plan.capacity === null) {
      badges.push('<span class="badge warn">' +
        esc(BASIS_LABEL[plan.quotaBasis] || 'no published capacity') + '</span>');
    } else {
      badges.push(plan.estimate
        ? '<span class="badge est">estimated capacity</span>'
        : '<span class="badge pub">' +
          esc(BASIS_LABEL[plan.quotaBasis] || 'published') + '</span>');
    }
    if (row.tier !== 'unranked') {
      badges.push('<span class="badge">' + TIER_LABEL[row.tier] + ' tier</span>');
    }
    if (plan.usageValue && plan.cost && plan.usageValue > plan.cost) {
      badges.push('<span class="badge pub">worth ' + fmtMoney(plan.usageValue) +
        ' at list price</span>');
    }
    if (plan.concurrency) {
      badges.push('<span class="badge">' + plan.concurrency + ' concurrent</span>');
    }
    if (plan.lineupPartial) {
      badges.push('<span class="badge warn">lineup may be incomplete</span>');
    }
    if (planFreeModels(plan).length) {
      var count = planFreeModels(plan).length;
      badges.push('<span class="badge free">' + count +
        ' free model' + (count === 1 ? '' : 's') + '</span>');
    }
    return '<div class="badges">' + badges.join('') + '</div>';
  }

  function lineupHtml(row) {
    var plan = row.plan;
    if (!plan.models.length) return '';
    if (needsModelMatch()) {
      var leftOut = plan.models.filter(isExcluded);
      var text = '<strong>' + row.matching.length + ' of ' + plan.models.length +
        ' offered models</strong> meet your picks.';
      if (leftOut.length) {
        text += ' You left out ' + leftOut.map(function (model) {
          return '<span class="struck">' + esc(model.name) + '</span>';
        }).join(', ') + '.';
      }
      return '<p class="why">' + text + '</p>';
    }
    return '<p class="why"><strong>' + plan.models.length +
      ' models</strong> on the plan.</p>';
  }

  function notesHtml(plan) {
    var body = [];
    if (plan.notes) body.push(esc(plan.notes));
    if (plan.retrieved) {
      body.push('<em>Prices confirmed ' + esc(plan.retrieved) + '.</em>');
    }
    if (plan.source) {
      body.push('<a href="' + esc(plan.source) + '" target="_blank" ' +
        'rel="noopener noreferrer">' + esc(plan.source.replace(/^https?:\/\//, '')) +
        '</a>');
    }
    if (!body.length) return '';
    return '<details class="notes"><summary>Notes and source</summary><p>' +
      body.join('<br>') + '</p></details>';
  }

  /* A plan that cannot rank by the active metric still gets a card when
   * nothing can rank: the reader sees the plan and the reason instead of an
   * empty list (the Free budget used to show no plan at all). */
  function notRankedWhyHtml(row, metric) {
    return '<p class="position-why"><b>Not ranked</b> \u2014 ' +
      esc(notRankedReason(row, metric)) +
      (row.capacity !== null ? ' \u00b7 ' + tokens(row.capacity) + '/mo' : '') +
      (row.strength !== null ? ' \u00b7 best ' + esc(strengthName()) + ' '
        + fmtNumber(row.strength) : '') +
      '.</p>';
  }

  function planCardHtml(row, index, ranked, metric, unranked) {
    var plan = row.plan;
    var isTop = !unranked && index === 0;
    return '<li class="plan' + (isTop ? ' top' : '') + (unranked ? ' unranked-card' : '') + '">' +
      '<div class="rank">' + (unranked ? '\u2013' : (index + 1)) + '</div>' +
      '<div>' +
        '<div class="title-row">' +
          '<h3>' + esc(plan.name) + '</h3>' +
          '<span class="provider">' + esc(plan.provider) + '</span>' +
          '<span class="cost">' + (plan.cost === 0 ? 'Free'
            : fmtMoney(plan.cost) + '<small>/mo</small>') + '</span>' +
        '</div>' +
        (unranked ? notRankedWhyHtml(row, metric)
          : positionWhyHtml(row, index, ranked, metric)) +
        '<div class="metrics">' + metricsHtml(row) + '</div>' +
        planBadgesHtml(row) +
        (row.matching.length ? '<div class="models">' + modelChipsHtml(row) + '</div>' : '') +
        freeModelsHtml(row) +
        provenanceHtml(row) +
        unscoredSupplyWarning(row) +
        splitModelNoteHtml(row) +
        lineupHtml(row) +
        notesHtml(plan) +
      '</div>' +
    '</li>';
  }

  function unrankedItemHtml(row, metric) {
    return '<div class="unranked-item">' +
      '<span class="cost">' + (row.plan.cost === 0 ? 'Free'
        : fmtMoney(row.plan.cost) + '/mo') + '</span>' +
      '<strong>' + esc(row.plan.name) + '</strong>' +
      '<p>' + esc(notRankedReason(row, metric)) +
      (row.capacity !== null ? ' \u00b7 ' + tokens(row.capacity) + '/mo' : '') +
      (row.strength !== null ? ' \u00b7 best ' + strengthLabel() + ' '
        + fmtNumber(row.strength) : '') +
      '</p>' +
      (row.matching.length
        ? '<div class="models">' + modelChipsHtml(row) + '</div>' : '') +
      freeModelsHtml(row) +
      '</div>';
  }

  function renderUnranked(rows, metric, forceOpen) {
    if (!rows.length) return '';
    var items = rows.slice().sort(function (a, b) {
      return a.plan.cost - b.plan.cost;
    }).map(function (row) {
      return unrankedItemHtml(row, metric);
    }).join('');
    return '<details class="unranked-block"' + (forceOpen ? ' open' : '') + '>' +
      '<summary>Not ranked by this metric (' + rows.length +
      '): no capacity or ' + esc(missingScore('benchmark')) + '</summary>' + items +
      '</details>';
  }

  var HIDDEN_LABEL = {
    overBudget: 'over budget',
    estimated: 'with only an estimated capacity',
    lineupUnknown: 'with no published model lineup',
    noModel: 'with no model that meets your picks',
    capacity: 'below the capacity you asked for'
  };

  function hiddenNoteHtml(excluded) {
    var counts = {};
    excluded.forEach(function (row) {
      counts[row.reason] = (counts[row.reason] || 0) + 1;
    });
    var parts = Object.keys(counts).map(function (reason) {
      return counts[reason] + ' ' + (HIDDEN_LABEL[reason] || reason);
    });
    if (!parts.length) return '';
    return 'Hidden by your filters: ' + parts.join(', ') + '.';
  }

  function describeQuery() {
    var parts = [];
    parts.push(state.categories.length
      ? 'benchmarks: ' + profile().map(function (cat) { return cat.label; }).join(' + ')
      : 'any benchmark (generic)');
    parts.push(state.budget === null ? 'Any budget'
      : state.budget === 0 ? 'Free plans and free models'
      : 'Up to ' + fmtMoney(state.budget) + ' a month');
    if (state.families.length) {
      parts.push('using ' + state.families.map(familyLabel).join(' or '));
    }
    if (state.picked.length) {
      var picked = state.picked.slice(0, 3);
      parts.push((state.families.length ? 'plus ' : 'using ') + picked.join(', ') +
        (state.picked.length > picked.length
          ? ' and ' + (state.picked.length - picked.length) + ' more' : ''));
    }
    if (state.strength) parts.push(TIER_LABEL[state.strength] + ' models or better');
    if (state.flashOnly) parts.push('with a strong flash model');
    if (state.excluded.length) {
      var names = state.excluded.slice(0, 3);
      parts.push('without ' + names.join(', ') +
        (state.excluded.length > names.length
          ? ' and ' + (state.excluded.length - names.length) + ' more' : ''));
    }
    if (state.minCapacity !== null) {
      parts.push('\u2265 ' + tokens(state.minCapacity) + ' tokens a month');
    }
    parts.push('ranked by ' + sortOption().label.toLowerCase());
    return parts.join(' \u00b7 ');
  }

  /* When nothing can be ranked by the chosen metric, offer the first metric
   * that can rank some of these plans. The user picks it; nothing is changed
   * behind their back. */
  function suggestedSort(rows) {
    var order = ['strength', 'value', 'capacity', 'price'];
    for (var i = 0; i < order.length; i++) {
      var option = SORTS.filter(function (s) { return s.value === order[i]; })[0];
      if (option.value === state.sort) continue;
      var count = rows.filter(function (row) {
        return isRankable(row, option.metric);
      }).length;
      if (count) return { option: option, count: count };
    }
    return null;
  }

  /* Nothing ranks: list every matching plan, cheapest first, each card
   * carrying its own reason. */
  function fallbackCardsHtml(rows, metric) {
    return rows.slice().sort(function (a, b) {
      return (a.plan.cost - b.plan.cost) ||
        ((b.capacity || 0) - (a.capacity || 0)) ||
        a.plan.name.localeCompare(b.plan.name);
    }).map(function (row, index, list) {
      return planCardHtml(row, index, list, metric, true);
    }).join('');
  }

  function emptyStateHtml(included) {
    if (!included.length) {
      return 'No plan matches all of these filters. Relax the budget or the ' +
        'model requirements.';
    }
    var suggestion = suggestedSort(included);
    return 'None of the ' + included.length + ' matching plans can be ranked by ' +
      'this metric. They are listed below, cheapest first, with the reason.' +
      (suggestion
        ? '<button type="button" class="empty-action" data-sort="' +
          suggestion.option.value + '">Rank by ' +
          esc(suggestion.option.label.toLowerCase()) + ' (' + suggestion.count +
          ')</button>'
        : '');
  }

  function render() {
    var included = [];
    var excluded = [];
    DATA.plans.forEach(function (plan) {
      var row = evaluate(plan);
      if (row.reason) excluded.push(row); else included.push(row);
    });

    var metric = sortOption().metric;
    var ranked = [];
    var unranked = [];
    included.forEach(function (row) {
      if (isRankable(row, metric)) ranked.push(row); else unranked.push(row);
    });
    sortRows(ranked, metric);

    el.query.textContent = describeQuery();
    el.count.textContent = [
      ranked.length + ' ranked',
      unranked.length + ' not ranked',
      excluded.length + ' hidden by filters'
    ].join(' \u00b7 ') + ' \u00b7 ' + sortOption().label;
    var noRank = !ranked.length && unranked.length > 0;
    /* Free plans are mostly without a published quota, so under the Free
     * budget the "Not ranked" block would hide half of them. When every
     * matching plan is free or includes free models, list all of them as
     * cards instead. */
    var allFree = included.length > 0 && included.every(function (row) {
      return planOffersFree(row.plan);
    });
    var extraCards = (noRank || allFree) && unranked.length
      ? fallbackCardsHtml(unranked, metric) : '';
    el.planList.innerHTML = ranked.length
      ? ranked.map(function (row, index) {
          return planCardHtml(row, index, ranked, metric);
        }).join('') + extraCards
      : '<li class="empty">' + emptyStateHtml(included) + '</li>' +
        (noRank ? fallbackCardsHtml(unranked, metric) : '');
    // the cards above already list these plans with their reason
    el.unranked.innerHTML = noRank || allFree
      ? '' : renderUnranked(unranked, metric, false);
    el.hidden.textContent = hiddenNoteHtml(excluded);
    writeHash();
  }

  function refresh() {
    syncControls();
    render();
  }

  /* ---------------- events ---------------- */

  function bindControls() {
    el.controls.addEventListener('submit', function (event) {
      event.preventDefault();
    });
    el.dataWarningToggle.addEventListener('click', function () {
      warningsExpanded = !warningsExpanded;
      fillDataWarnings();
    });

    el.budgetInput.addEventListener('input', function () {
      var raw = el.budgetInput.value.trim();
      var value = Number(raw);
      state.budget = raw === '' || isNaN(value) ? null : Math.max(0, value);
      buildBudgetChips();
      render();
    });

    el.flashOnly.addEventListener('change', function () {
      state.flashOnly = el.flashOnly.checked;
      render();
    });

    el.publishedOnly.addEventListener('change', function () {
      state.publishedOnly = el.publishedOnly.checked;
      render();
    });

    el.sortSelect.addEventListener('change', function () {
      state.sort = el.sortSelect.value;
      render();
    });

    el.useSearch.addEventListener('input', function () {
      buildModelPickers();
    });

    el.useAll.addEventListener('click', function () {
      state.families = [];
      state.picked = [];
      state.excluded = [];
      refresh();
    });

    el.leaveClear.addEventListener('click', function () {
      state.excluded = [];
      refresh();
    });

    el.useChips.addEventListener('click', function (event) {
      var pick = event.target.closest('.model-pick');
      if (!pick) return;
      excludeModel(pick.getAttribute('data-model'));
      refresh();
    });

    el.leaveChips.addEventListener('click', function (event) {
      var pick = event.target.closest('.model-pick');
      if (!pick) return;
      includeModel(pick.getAttribute('data-model'));
      refresh();
    });

    el.planList.addEventListener('click', function (event) {
      var more = event.target.closest('.more-models');
      if (more) {
        var plan = more.getAttribute('data-plan');
        expanded[plan] = !expanded[plan];
        render();
        return;
      }
      var action = event.target.closest('.empty-action');
      if (action) {
        state.sort = action.getAttribute('data-sort');
        refresh();
      }
    });

    el.reset.addEventListener('click', function () {
      state = {
        categories: [], budget: null, families: [], picked: [], excluded: [],
        strength: null, flashOnly: false, minCapacity: null,
        publishedOnly: false, sort: 'overall'
      };
      expanded = {};
      el.budgetInput.value = '';
      el.useSearch.value = '';
      refresh();
    });

    window.addEventListener('hashchange', function () {
      readHash();
      refresh();
    });
  }

  function cacheElements() {
    ['controls', 'category-chips', 'category-note', 'budget-chips',
      'budget-input', 'family-chips', 'use-search',
      'use-all', 'use-chips', 'use-count', 'leave-chips', 'leave-count',
      'leave-clear', 'strength-chips', 'strength-hint',
      'flash-only', 'capacity-chips', 'published-only', 'sort-select',
      'query', 'count', 'plan-list', 'unranked', 'hidden', 'reset',
      'data-warnings', 'data-warning-count', 'data-warning-toggle',
      'data-warning-list']
      .forEach(function (id) {
        var key = id.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
        el[key] = document.getElementById(id);
      });
  }

  /* The strength hint states the tier rule of the active benchmark profile and
     the request size. Both come from the payload, so the page cannot drift
     from data/assumptions.json. */
  function fillStrengthHint() {
    var rules = profile().map(function (cat) { return cat.legend; }).join('; ');
    el.strengthHint.textContent = 'A model reaches a tier when: ' + rules +
      '. The chosen tier is a floor: weaker models are ignored, including when ' +
      'working out capacity and value.';
    var node = document.getElementById('legend-request-tokens');
    if (node) {
      node.textContent = DATA.benchmarkRequestTokens.toLocaleString('en-US');
    }
  }

  /* Generation-time data audit: every gap the build could not fill, shown
     before anything is ranked. Without this a silent gap can decide a winner. */
  var warningsExpanded = false;
  function fillDataWarnings() {
    var warnings = DATA.dataWarnings || [];
    if (!warnings.length) { el.dataWarnings.hidden = true; return; }
    el.dataWarnings.hidden = false;
    el.dataWarningCount.textContent = '(' + warnings.length + ')';
    var list = warningsExpanded ? warnings : warnings.slice(0, 5);
    el.dataWarningList.innerHTML = list.map(function (w) {
      var subject = [w.provider, w.plan, w.model].filter(Boolean).join(' \u00b7 ');
      return '<li><b>' + esc(w.kind) + '</b> ' + esc(subject) +
        (w.detail ? ' \u2014 ' + esc(w.detail) : '') + '</li>';
    }).join('');
    if (warnings.length > 5) {
      el.dataWarningToggle.hidden = false;
      el.dataWarningToggle.textContent = warningsExpanded ? 'Show less' : 'Show all ' + warnings.length;
    } else {
      el.dataWarningToggle.hidden = true;
    }
  }

  /* The "How this picker scores and sorts" box quotes the same numbers as the
     payload: the score scale, the tier floors, the coding rule and the
     request size. */
  function fillAbout() {
    var set = function (id, value) {
      var node = document.getElementById(id);
      if (node && value !== null && value !== undefined) {
        node.textContent = value;
      }
    };
    var scale = DATA.scale;
    if (scale) {
      set('about-scale', scale.mean + ' + ' + scale.step + ' \u00d7 z');
    }
    var floors = DATA.generic ? DATA.generic.floors : null;
    if (floors) {
      set('about-floor-frontier', floors.frontier);
      set('about-floor-strong', floors.strong);
      set('about-floor-capable', floors.capable);
    }
    var coding = null;
    DATA.categories.forEach(function (cat) {
      if (cat.id === 'coding') coding = cat;
    });
    if (coding) set('about-coding-rule', coding.legend);
    set('about-request-tokens',
        DATA.benchmarkRequestTokens.toLocaleString('en-US'));
  }

  function fillAssumptions() {
    var list = document.getElementById('assumption-list');
    list.innerHTML = DATA.assumptions.map(function (line) {
      return '<li>' + esc(line) + '</li>';
    }).join('') + '<li>Data generated from ' + esc(DATA.generated) +
      '. Model scores: ' + esc(DATA.benchmarkRequestTokens.toLocaleString('en-US')) +
      ' tokens per request.</li>';
  }

  function init() {
    cacheElements();
    fillDataWarnings();
    fillAbout();
    readHash();
    // A shared link can name a model that the data no longer has; drop it so
    // the pickers and the filter cannot disagree.
    var known = DATA.models.map(function (model) { return model.name; });
    var keep = function (name) { return known.indexOf(name) !== -1; };
    state.excluded = state.excluded.filter(keep);
    state.picked = state.picked.filter(keep).filter(function (name) {
      return state.excluded.indexOf(name) === -1;
    });
    buildSortSelect();
    syncBudgetInput();
    bindControls();
    fillAssumptions();
    refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
