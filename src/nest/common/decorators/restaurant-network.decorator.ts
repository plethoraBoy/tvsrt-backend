import { SetMetadata } from "@nestjs/common";

export const RESTAURANT_NETWORK_KEY = "restaurant_network_only";

/** Marks mutations that floor staff may only perform from the restaurant LAN. */
export const RestaurantNetworkOnly = () => SetMetadata(RESTAURANT_NETWORK_KEY, true);
