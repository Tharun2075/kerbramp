// Written by tests/engine/save-samples.mjs from real answers. Do not edit by hand.
export default {
 "1": {
  "at": "2026-12-27T00:04:41.347Z",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "answers": {
   "18:color-contrast:2f214867037e8048": {
    "patch": {
     "op": "setStyle",
     "name": "color",
     "value": "#747474"
    },
    "why": "The text is too close in colour to its background. A fixed rule moved it until it stands out.",
    "confidence": "high"
   },
   "31:button-name:5e5407caf783cb2f": {
    "patch": {
     "op": "setAttr",
     "name": "aria-label",
     "value": "Submit form"
    },
    "why": "The button has no text and uses an icon, so it needs a label to tell screen reader users it submits the form.",
    "confidence": "high"
   },
   "22:heading-order:573000717bf3cb25": {
    "patch": {
     "op": "setTag",
     "name": "",
     "value": "h2"
    },
    "why": "The heading jumps from level 1 to level 4. A fixed rule closed the gap.",
    "confidence": "low"
   },
   "0:html-has-lang:b7d082ee12e91b75": {
    "patch": {
     "op": "setAttr",
     "name": "lang",
     "value": "en"
    },
    "why": "The HTML element is missing a language attribute, which is necessary for screen readers to use the correct pronunciation.",
    "confidence": "high"
   },
   "19:image-alt:7e588414971106f9": {
    "patch": {
     "op": "setAttr",
     "name": "alt",
     "value": "A simple illustration of a house."
    },
    "why": "The image is a decorative or illustrative graphic of a house and needs a description.",
    "confidence": "low"
   },
   "25:label:927b37f1b9bfdb6f": {
    "patch": {
     "op": "setAttr",
     "name": "id",
     "value": "name-input"
    },
    "why": "The input field needs an ID to be programmatically associated with its preceding label.",
    "confidence": "high"
   }
  }
 },
 "2": {
  "at": "2026-12-27T00:04:52.274Z",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "answers": {
   "32:color-contrast:63f0b8bed24f1deb": {
    "patch": {
     "op": "setStyle",
     "name": "color",
     "value": "#7a7369"
    },
    "why": "The text is too close in colour to its background. A fixed rule moved it until it stands out.",
    "confidence": "high"
   },
   "23:heading-order:8b10d3b63eabe8f7": {
    "patch": {
     "op": "setTag",
     "name": "",
     "value": "h2"
    },
    "why": "The heading jumps from level 1 to level 3. A fixed rule closed the gap.",
    "confidence": "low"
   },
   "22:image-alt:4a7c35228f59d3cf": {
    "patch": {
     "op": "setAttr",
     "name": "alt",
     "value": "Teal serving bowl"
    },
    "why": "The image shows a teal bowl which is described in the nearby text as a serving bowl.",
    "confidence": "low"
   },
   "26:image-alt:46fc72293334e08b": {
    "patch": {
     "op": "setAttr",
     "name": "alt",
     "value": "Terracotta water jug"
    },
    "why": "The image shows a terracotta colored jug which is described in the nearby text as a water jug.",
    "confidence": "low"
   },
   "30:image-alt:a64820eecedcf088": {
    "patch": {
     "op": "setAttr",
     "name": "alt",
     "value": "Pair of cups"
    },
    "why": "The image shows the cups mentioned in the nearby text.",
    "confidence": "low"
   },
   "36:label:73aa415cddabe37d": {
    "patch": {
     "op": "setAttr",
     "name": "aria-label",
     "value": "Email address"
    },
    "why": "This field has no label. A fixed rule took one from the page's own code; check that it fits.",
    "confidence": "high"
   },
   "9:link-name:a40674c6b1ec34e8": {
    "patch": {
     "op": "setAttr",
     "name": "aria-label",
     "value": "Basket"
    },
    "why": "The link contains an icon but no text describing its destination.",
    "confidence": "high"
   },
   "17:select-name:6057cb9748ce0c5d": {
    "person": "This field has no label and the code gives no hint. Someone must say what belongs here."
   }
  }
 },
 "3": {
  "at": "2026-12-27T00:04:56.473Z",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "answers": {
   "24:button-name:5e5407caf783cb2f": {
    "patch": {
     "op": "setAttr",
     "name": "aria-label",
     "value": "Search"
    },
    "why": "The button contains a search icon and is located next to a search input field.",
    "confidence": "high"
   },
   "18:color-contrast:8a26432540c9186d": {
    "patch": {
     "op": "setStyle",
     "name": "color",
     "value": "#757575"
    },
    "why": "The text is too close in colour to its background. A fixed rule moved it until it stands out.",
    "confidence": "high"
   },
   "14:heading-order:573000717bf3cb25": {
    "patch": {
     "op": "setTag",
     "name": "",
     "value": "h3"
    },
    "why": "The heading jumps from level 2 to level 4. A fixed rule closed the gap.",
    "confidence": "low"
   },
   "0:html-has-lang:b7d082ee12e91b75": {
    "patch": {
     "op": "setAttr",
     "name": "lang",
     "value": "en"
    },
    "why": "The HTML element is missing a language attribute.",
    "confidence": "low"
   },
   "10:image-alt:81a532ee34a15a8a": {
    "patch": {
     "op": "setAttr",
     "name": "alt",
     "value": "A simple illustration of the Harbour Street Library building."
    },
    "why": "The image is a visual representation of the library mentioned in the text.",
    "confidence": "low"
   },
   "23:label:446c397bb43e7a1a": {
    "patch": {
     "op": "setAttr",
     "name": "id",
     "value": "title-or-author-label"
    },
    "why": "The input field needs an ID to be programmatically associated with its preceding label.",
    "confidence": "high"
   }
  }
 },
 "4": {
  "at": "2026-12-27T00:05:03.100Z",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "answers": {
   "0:html-lang-valid:cf31c7d43ba93a96": {
    "patch": {
     "op": "setAttr",
     "name": "lang",
     "value": "en"
    },
    "why": "The language attribute uses the full word 'english' instead of the standard ISO 639-1 code 'en'.",
    "confidence": "high"
   },
   "16:empty-heading:021eeeec53e9a6f6": {
    "person": "The page does not prove a name. A draft that was not used: \"Event Information\"."
   },
   "22:input-image-alt:041b0b88efc46139": {
    "person": "A person, or a model that sees the picture, must say what it shows."
   }
  }
 },
 "5": {
  "at": "2026-12-27T00:05:08.886Z",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "answers": {
   "30:color-contrast:e45e800805588864": {
    "patch": {
     "op": "setStyle",
     "name": "color",
     "value": "#6f757a"
    },
    "why": "The text is too close in colour to its background. A fixed rule moved it until it stands out.",
    "confidence": "high"
   },
   "38:aria-toggle-field-name:3e564037f0df919b": {
    "patch": {
     "op": "setAttr",
     "name": "aria-label",
     "value": "Send me a reminder before the first class"
    },
    "why": "The switch needs a label so users know what setting it controls.",
    "confidence": "high"
   },
   "31:heading-order:677dfc8a2943b6c3": {
    "patch": {
     "op": "setTag",
     "name": "",
     "value": "h3"
    },
    "why": "The heading jumps from level 2 to level 5. A fixed rule closed the gap.",
    "confidence": "low"
   },
   "39:aria-command-name:ab6d4f2f0607c606": {
    "person": "The page does not prove a name. A draft that was not used: \"Go\"."
   },
   "32:valid-lang:bd7cdf825345ef2f": {
    "patch": {
     "op": "setAttr",
     "name": "lang",
     "value": "es"
    },
    "why": "The language code for Spanish should be 'es' instead of 'spanish'.",
    "confidence": "high"
   },
   "36:label:7cf7ec86601829f3": {
    "person": "This field has no label and the code gives no hint. Someone must say what belongs here."
   },
   "9:svg-img-alt:44ebd5cf57e58f45": {
    "person": "A person, or a model that sees the picture, must say what it shows."
   }
  }
 }
};
