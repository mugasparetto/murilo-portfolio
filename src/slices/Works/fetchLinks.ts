import model from "./model.json";

/**
 * The fields of each linked work the homepage query asks for, as
 * `fetchLinks` (`work.title`, `work.medias`, …), read off this slice's own
 * model so there is one list of them.
 *
 * Prismic is meant to send these unasked: the Works link in the model names
 * them, and the API fetches whatever the *pushed* copy of the model names.
 * But Slice Machine doesn't see a change to that list as a change to push, so
 * a field added to it locally (`medias`, on 2026-12-02) never got to Prismic
 * and never arrived. Asked for by name, it does. A `fetchLinks` replaces the
 * model's list rather than adding to it, which is why it is the whole list.
 */
export const WORK_LINKS: string[] = model.variations.flatMap((variation) =>
  variation.primary.works.config.fields.works.config.customtypes.flatMap(
    ({ id, fields }) =>
      fields.map((field) =>
        typeof field === "string" ? `${id}.${field}` : `${id}.${field.id}`,
      ),
  ),
);
