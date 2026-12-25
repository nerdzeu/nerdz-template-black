Nerdz Legacy (formerly Nerdz Black) - The original NERDZ template. See COPYING for license.

FILES/DIRECTORY ORGANIZATION
==============================

Every template for NERDZ must have the same structure of this one, which is:  
  

`./base`: [this folder contains "basic" pages used by the php scripts with the same name (i.e. about.html is used when you go to /about.php)]  
`./base/images`: [this folder contains images for the `base` files, divided in online and offline folders.]  
`./css`: [this folder contains css files. To understand what is used where, read (and/or modify) `template.values`]  
`./home`: [this folder contains files used in the homepage (for registered users), layouts and profile list.]  
`./js`: [this folder contains javascript files. To understand what is used where, read (and/or modify) `template.values`]  
`./pm`: [this folder contains files used for PMs]  
`./preferences`: [This only exists in the default template, as it would be a security risk to have it in every template.]  
`./profile`: [this folder contains files used to show a user profile]  
`./profile/images`: [this folder contains images for the `profile` files]  
`./project`: [this folder contains files used in the projects section]  

  
FILE: template.values
---------------------
This file allows the template creator to specify javascript and css files to be included in following pages:  

> codelist.php, error.php, faq.php, home.php, index.php, information.php, list.php, pm.php, preferences.php, profile.php, project.php, rank.php, reset.php, share.php, stats.php, terms.php

Most important, note that in the two `javascript` and `css` sections it's possible to specify the default css and js file:  
`default: "js/default.js"`  
`default: "css/default.css"`  

The file specified will be included in every page listed above and always before other files. By doing so you can create general css rules in the default file and then overwrite them with more specific rules when needed.  

Recently the possibility of including static variables and language strings directly from this file was added. Please see the example in the default template. You will need an updated core.

The file also includes a `langs` section, which is used to specify *only* the default language. The syntax `%lang%` is mandatory so that you can create json language files organized by language.  
   
  
FILE: NAME
----------
The NAME file must always be present and in the template root folder. It's content is the template name.  
  
  
  
Variables
---------
Template variables are organized in this structure:  
1. Variables ending in *_b* are boolean variables used in ifs and control flow structures  
2. Variables ending in *_a* are array and the various elements (if they're multidimensional arrays) are found in the `template.variables` file. They're used in loops or for static access to single elements.  
3. Variables ending in *_n* are nerdz variables, not arrays nor boolean. They're almost always used in print funtions.  
4. Language variables. They're the variables that don't fit in any of the previous categories. This variables are NOT found in the `template.variables`, as they're generated from the language files (json), and they're case INSENSITIVE.  
  
  
  
JAVASCRIPT API
--------------
Javascript APIs are available to allow for easy template creation.
JQuery is included in every NERDZ page.  
  

Writing files
-------------
To write .html files, see the guide to RAINTPL.  
  
  
CSS
---
The CSS classes `quote` and `spoiler` are mandatory, as they're the classes used for those BBCode tags.  
Add them to the default css or just in the css file(s) used in pages that will be using those tags (home, profile, project).  

The classes `.img_frame` and `.img_frame-extended` are also mandatory, as they're the classes used to show images.


Checks
------
The CI runs `ci/check.sh`, and so can you:

```sh
npm ci
ci/check.sh          # everything (Docker and Chrome or Chromium needed)
ci/check.sh lint     # only stylelint, eslint and the template.values check
ci/check.sh site     # only the stack, render, PHP log and HTML checks (what nerdz.eu's CI runs)
```

`ci/check.sh` runs, failing on the first problem:

1. **stylelint** on the CSS and **eslint** on the JavaScript (the vendored jQuery plugins are skipped);
2. a **template.values** check: it parses, every CSS and JS file it names exists, and the
   language files that exist (they are optional) parse;
3. a throwaway **stack** (`ci/stack.sh`): nerdz.eu cloned from GitHub, dependencies from its
   `composer.lock`, the schema from nerdzeu/docker plus `ci/seed.sql`, PHP in the production
   image behind Caddy for TLS. The template is served as template 1 to the test user and as
   template 0 to guests;
4. **render** (`ci/render.mjs`): every page, as a guest and as the test user, at 1440px and 1024px
   (this template is desktop-only: phones get the mobile template). It fails on HTTP errors,
   JavaScript or console errors, horizontal overflow and broken interactions (comments,
   notifications, PMs, settings tabs);
5. the **PHP error log** must stay empty: no error, warning or deprecation;
6. **html-validate** (standard and accessibility rules) on the HTML the server sent, including
   the fragments loaded over AJAX;
7. **Lighthouse** (`ci/lighthouserc.cjs`, desktop): performance at least 90, best practices and
   accessibility 100, SEO 100 on guest pages and 90 on logged-in ones (the site gives them no
   meta description), CLS at most 0.1.

Targets are 24 px at least (WCAG 2.2, 2.5.8): the arrows that are links have a 24 px box with
the 8 px arrow drawn inside it (`::after`), and the links of the side columns are 24 px lines.

Screenshots, the validated HTML and the Lighthouse reports end up in `.ci-out/`.

Useful settings: `NERDZ_SRC=/path/to/nerdz.eu` tests against a local checkout instead of a
clone, `NERDZ_REF` picks the branch to clone, `KEEP_STACK=1` leaves the stack running
(then `ci/stack.sh down`). The stack listens on ports 55432, 58080 and 58443; see the top of
`ci/stack.sh` to change them.

A change that needs new code of nerdz.eu, or new migrations of nerdz-api, goes in branches with the
**same name** in each repository: the CI tests them together (`NERDZ_BRANCH` in `ci/stack.sh`), so
every pull request can pass before any is merged. Merge nerdz-api first, then nerdz.eu (which pins the
templates' commits), then the templates.
