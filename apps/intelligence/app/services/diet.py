"""Single source of truth for dietary + allergen hard constraints.

Every path that can surface a dish (shortlist, GPT post-filter, backfill,
alternatives, fallbacks) must go through ``allows`` so a vegan or a
nut-allergic user is protected identically everywhere.

Catalog vocabulary (``app/data/dishes.json``):
  dietary_tags: vegetarian, vegan, non_veg
  allergens:    dairy, gluten, eggs, nuts, shellfish, soy

Unsupported (no catalog data yet, ignored): jain, halal, kosher, keto.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable, Optional, Union

from app.data.dishes import DishRecord
from app.schemas.request import UserContext

# Free-text restriction / allergy labels → canonical form.
_RESTRICTION_ALIASES = {
    "veg": "vegetarian",
    "veggie": "vegetarian",
    "vegetarian": "vegetarian",
    "vegan": "vegan",
    "plant_based": "vegan",
    "non_veg": "non_veg",
    "nonveg": "non_veg",
    "non_vegetarian": "non_veg",
}

# "X-free" restrictions are enforced as allergen exclusions.
_FREE_FROM = {
    "gluten_free": "gluten",
    "gf": "gluten",
    "dairy_free": "dairy",
    "lactose_free": "dairy",
    "egg_free": "eggs",
    "eggless": "eggs",
    "nut_free": "nuts",
    "shellfish_free": "shellfish",
}

_ALLERGEN_ALIASES = {
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "gluten": "gluten",
    "wheat": "gluten",
    "egg": "eggs",
    "eggs": "eggs",
    "nut": "nuts",
    "nuts": "nuts",
    "peanut": "nuts",
    "peanuts": "nuts",
    "tree_nuts": "nuts",
    "shellfish": "shellfish",
    "seafood": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "soy": "soy",
    "soya": "soy",
}

# Animal products a vegan dish must not contain.
_VEGAN_EXCLUDED_ALLERGENS = {"dairy", "eggs", "shellfish"}


def _norm(label: str) -> str:
    return label.strip().lower().replace("-", "_").replace(" ", "_")


@dataclass(frozen=True)
class DietRules:
    """Normalized hard constraints for one request."""

    restrictions: frozenset[str] = frozenset()  # vegetarian | vegan | non_veg
    excluded_allergens: frozenset[str] = frozenset()

    @property
    def is_empty(self) -> bool:
        return not self.restrictions and not self.excluded_allergens


RulesLike = Union[DietRules, Iterable[str], None]


def make_rules(restrictions: Iterable[str] = (), allergies: Iterable[str] = ()) -> DietRules:
    diets: set[str] = set()
    excluded: set[str] = set()
    for raw in restrictions or ():
        key = _norm(raw)
        if key in _FREE_FROM:
            excluded.add(_FREE_FROM[key])
        elif key in _RESTRICTION_ALIASES:
            diets.add(_RESTRICTION_ALIASES[key])
    for raw in allergies or ():
        key = _norm(raw)
        excluded.add(_ALLERGEN_ALIASES.get(key, key))
    return DietRules(frozenset(diets), frozenset(excluded))


def as_rules(rules: RulesLike) -> DietRules:
    """Accept a ready DietRules or a plain restriction list (legacy callers)."""
    if isinstance(rules, DietRules):
        return rules
    return make_rules(restrictions=list(rules or []))


def rules_for(ctx: Optional[UserContext]) -> DietRules:
    """Explicit preferences win; otherwise fall back to the game's diet choice."""
    if ctx is None:
        return DietRules()
    prefs = ctx.preferences
    restrictions: list[str] = list(prefs.dietary_restrictions) if prefs else []
    if not restrictions and ctx.game_data and ctx.game_data.diet_preference:
        restrictions = [ctx.game_data.diet_preference]
    allergies = list(prefs.allergies) if prefs else []
    return make_rules(restrictions, allergies)


def allows(dish: DishRecord, rules: RulesLike) -> bool:
    r = as_rules(rules)
    if r.is_empty:
        return True
    tags = {t.lower() for t in dish.dietary_tags}
    allergens = {a.lower() for a in dish.allergens}

    if r.excluded_allergens & allergens:
        return False
    # Vegan needs the explicit tag: ghee/butter/honey aren't always listed as
    # allergens, so "vegetarian minus dairy/eggs" is not a safe inference.
    if "vegan" in r.restrictions and (
        "vegan" not in tags or allergens & _VEGAN_EXCLUDED_ALLERGENS
    ):
        return False
    if "vegetarian" in r.restrictions and "non_veg" in tags:
        return False
    if "non_veg" in r.restrictions and "non_veg" not in tags:
        return False
    return True


# Live Swiggy items carry only a veg flag and free text, no allergen list: allergens are matched on the words in the
# name and description (English and the Indian dish words that imply them). Conservative on purpose: a false "no"
# hides one dish, a false "yes" puts something they can't eat in front of them.
_ALLERGEN_WORDS = {
    "dairy": ("milk", "cheese", "paneer", "butter", "cream", "ghee", "curd", "dahi", "yogurt", "yoghurt", "lassi", "malai",
              "khoya", "mawa", "makhani", "raita", "kheer", "rabri", "rasmalai", "shake", "latte", "mozzarella", "kulfi"),
    "eggs": ("egg", "eggs", "omelette", "omelet", "anda", "bhurji", "mayo", "mayonnaise"),
    "nuts": ("nut", "nuts", "peanut", "cashew", "kaju", "almond", "badam", "pista", "pistachio", "walnut", "hazelnut",
             "praline", "satay", "korma", "shahi"),
    "gluten": ("wheat", "maida", "atta", "naan", "roti", "paratha", "kulcha", "bread", "bun", "pav", "pasta", "pizza",
               "burger", "sandwich", "wrap", "noodle", "noodles", "momo", "momos", "samosa", "puri", "bhatura", "bhature",
               "cake", "cookie", "brownie", "seitan", "semolina", "rava", "suji", "sooji"),
    "shellfish": ("prawn", "prawns", "shrimp", "crab", "lobster", "jhinga", "scampi", "shellfish"),
    "soy": ("soy", "soya", "tofu", "edamame", "miso"),
}
_WORD = re.compile(r"[a-z]+")


def allows_item(name: str, description: Optional[str], is_veg: Optional[bool], rules: RulesLike) -> bool:
    """Hard limits on a live menu item (name/description/veg flag only). Veg and vegan drop items Swiggy marks
    non-veg; vegan also drops dairy and egg words; allergies drop items whose words name the allergen. Unknown veg
    flags pass (as the discovery service treats them)."""
    r = as_rules(rules)
    if r.is_empty:
        return True
    if r.restrictions & {"vegetarian", "vegan"} and is_veg is False:
        return False
    # "non_veg" is what they eat, not a limit: a veg dish they ask for is still fine here.
    excluded = set(r.excluded_allergens) | (_VEGAN_EXCLUDED_ALLERGENS - {"shellfish"} if "vegan" in r.restrictions else set())
    if not excluded:
        return True
    words = set(_WORD.findall(f"{name} {description or ''}".lower()))
    return not any(words & set(_ALLERGEN_WORDS.get(a, (a,))) for a in excluded)
