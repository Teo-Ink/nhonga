# Redesign baseline and results (UX-15)

Measured at 360 to 375 px wide. "Before" is the staging site on 29 Nov 2026
(commit `556442a`), read in a browser. "After" is a local production build of
this branch with the demo catalogue.

| Measure                                            | Before                                            | After                            |
| -------------------------------------------------- | ------------------------------------------------- | -------------------------------- |
| Sticky header height on phones                     | 118 px                                            | 57 px                            |
| Search field on results and listing pages (phones) | none                                              | in the header                    |
| First listing on the home page                     | about 1.7 screens down                            | in the first screen at 360 x 640 |
| First search result                                | 451 px from the top                               | under 260 px                     |
| Home HTML, uncompressed                            | not measured                                      | 168 KB                           |
| Home HTML, gzip                                    | 334 KB as transferred (compression not confirmed) | 25 KB                            |
| Search results HTML, gzip                          | 119 KB as transferred                             | 13 KB                            |
| Listing HTML, gzip                                 | 152 KB as transferred                             | 18 KB                            |

The before and after HTML sizes are not like for like: staging holds more
listings than the local demo catalogue, and whether staging compresses its
responses was not checked. Re-measure on staging after this branch is deployed.

Not measured yet: compressed JavaScript on first load, Largest Contentful
Paint on a throttled connection, total page weight. Lighthouse was not
available where this branch was built.
