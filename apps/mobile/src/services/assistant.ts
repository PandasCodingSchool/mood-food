// Ask MoodFood (global): a food chat that finds live dishes and restaurants near the delivery address. Stateless on
// the server: the app keeps the turns and sends the last few each time (POST /assistant).
import { API_BASE_URL, getHeaders } from './apiBase';
import type { MenuSearchHit, RestaurantHit } from './swiggyOrder';

export interface AssistantTurn { role: 'user' | 'assistant'; content: string }
export interface AssistantScreen { restaurantName?: string | null; dishName?: string | null; query?: string | null }

export interface AssistantAnswer {
  reply: string;
  dishes: MenuSearchHit[];
  restaurants: RestaurantHit[];
  addressRequired: boolean;
}

const MAX_TURNS = 12;

function dish(d: Record<string, unknown>): MenuSearchHit | null {
  if (!d.id || !d.restaurant_id) return null;
  return {
    id: String(d.id), name: String(d.name ?? ''), price: typeof d.price === 'number' ? d.price : null,
    restaurantId: String(d.restaurant_id), restaurantName: (d.restaurant_name as string | null) ?? null,
    rating: typeof d.rating === 'number' ? d.rating : null, imageUrl: (d.image_url as string | null) ?? null,
    isVeg: typeof d.is_veg === 'boolean' ? d.is_veg : null,
  };
}

function restaurant(r: Record<string, unknown>): RestaurantHit | null {
  if (!r.id || !r.name) return null;
  return {
    id: String(r.id), name: String(r.name), rating: typeof r.rating === 'number' ? r.rating : null,
    etaMin: typeof r.eta_min === 'number' ? r.eta_min : null, distanceKm: null,
    cuisines: Array.isArray(r.cuisines) ? (r.cuisines as unknown[]).map(String) : [],
    imageUrl: (r.image_url as string | null) ?? null, isOpen: true,
    costForTwo: typeof r.cost_for_two === 'number' ? r.cost_for_two : null,
  };
}

/** The answer, or an error message to show in the chat. Never throws. */
export async function askMoodFood(turns: AssistantTurn[], addressId: string | null | undefined, screen?: AssistantScreen):
  Promise<AssistantAnswer | { error: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/assistant`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ messages: turns.slice(-MAX_TURNS), addressId: addressId ?? null, screen: screen ?? null }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 429) return { error: "That's a lot of questions at once. Give it a minute." };
    if (!res.ok || data.success === false) return { error: (data.message as string) || "I couldn't reach the kitchen just now. Try again in a moment." };
    return {
      reply: String(data.reply ?? ''),
      dishes: ((data.dishes as Record<string, unknown>[]) ?? []).map(dish).filter((d): d is MenuSearchHit => !!d),
      restaurants: ((data.restaurants as Record<string, unknown>[]) ?? []).map(restaurant).filter((r): r is RestaurantHit => !!r),
      addressRequired: !!data.address_required,
    };
  } catch {
    return { error: "I couldn't reach the kitchen just now. Try again in a moment." };
  }
}
