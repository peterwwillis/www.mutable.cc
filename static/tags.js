/* Filter the projects and blog lists by tag.

   The tag cloud buttons sit above a list whose items carry
   data-tags="tag1 tag2". Clicking a tag hides the items without that tag.
   Clicking the active tag again, or the All button, shows everything. */
(function () {
  'use strict';

  var clouds = document.querySelectorAll('.tag-cloud');
  if (!clouds.length) return;

  var items = Array.prototype.slice.call(document.querySelectorAll('[data-tags]'));
  var status = document.getElementById('tag-status');
  var projects = document.querySelector('.project-sections');
  var noun = projects ? 'projects' : 'posts';
  var active = '';

  function matches(item, tag) {
    if (!tag) return true;
    return (item.getAttribute('data-tags') || '').split(' ').indexOf(tag) !== -1;
  }

  function pruneProjectSections() {
    /* Hide lists that lost every item, their group heading, and the
       sections that then have nothing left. */
    Array.prototype.forEach.call(document.querySelectorAll('.project-list'), function (list) {
      var any = false;
      Array.prototype.forEach.call(list.querySelectorAll('li'), function (li) {
        if (!li.hidden) any = true;
      });
      list.hidden = !any;
      var heading = list.previousElementSibling;
      if (heading && heading.tagName === 'H3') heading.hidden = !any;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.project-section'), function (section) {
      var any = false;
      Array.prototype.forEach.call(section.querySelectorAll('.project-list'), function (list) {
        if (!list.hidden) any = true;
      });
      section.hidden = !any;
    });
    /* The table of contents points at headings a filter may hide. */
    var toc = document.querySelector('.toc');
    if (toc) toc.hidden = Boolean(active);
  }

  function apply(tag) {
    active = tag;
    Array.prototype.forEach.call(clouds, function (cloud) {
      Array.prototype.forEach.call(cloud.querySelectorAll('button[data-tag]'), function (button) {
        var pressed = button.getAttribute('data-tag') === tag;
        button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      });
    });

    var shown = 0;
    items.forEach(function (item) {
      var match = matches(item, tag);
      item.hidden = !match;
      if (match) shown += 1;
    });

    if (projects) pruneProjectSections();

    if (status) {
      status.textContent = tag
        ? 'Showing ' + shown + ' of ' + items.length + ' ' + noun +
          ' tagged "' + tag + '".'
        : '';
    }
  }

  Array.prototype.forEach.call(clouds, function (cloud) {
    cloud.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-tag]');
      if (!button) return;
      var tag = button.getAttribute('data-tag');
      apply(tag === active ? '' : tag);
    });
  });
})();
