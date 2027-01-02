ALTER TABLE "footage_renders" ADD COLUMN "has_ai" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- The label of an edited video no longer says that nothing in it was made by
-- AI: ScaleX can't know that. Drafts that still say so get today's sentence, in
-- the draft and in every proposal about it that waits for an answer, so that a
-- yes still fits the text. What was approved, or is out, stays word for word.
DO $$
DECLARE
  was CONSTANT text := 'AI-assisted edit of real footage. No AI-generated imagery.';
  says CONSTANT text := 'Edited with AI assistance.';
  item record;
  ask record;
  act jsonb;
BEGIN
  FOR item IN
    SELECT ci.id, ci.profile_id, ci.publish_proposal_id
    FROM content_items ci
    WHERE ci.status = 'drafted'
      AND (position(was IN ci.body) > 0
        OR position(was IN ci.disclosure) > 0
        OR position(was IN coalesce(ci.provenance #>> '{media,label}', '')) > 0)
      AND NOT EXISTS (
        SELECT 1 FROM proposals p
        WHERE p.profile_id = ci.profile_id
          AND p.status = 'approved'
          AND (p.id = ci.publish_proposal_id OR p.action #>> '{detail,item_id}' = ci.id::text)
      )
  LOOP
    -- The proposals first, as an approval locks them.
    FOR ask IN
      SELECT p.id, p.profile_id, p.blocked_by_limit, p.action
      FROM proposals p
      WHERE p.profile_id = item.profile_id
        AND p.status = 'pending'
        AND (p.id = item.publish_proposal_id OR p.action #>> '{detail,item_id}' = item.id::text)
        AND position(was IN p.action::text) > 0
      FOR UPDATE
    LOOP
      act := replace(ask.action::text, was, says)::jsonb;
      -- An ad is tied to its caption and video by a hash (approvedPublishHash).
      IF act #>> '{detail,ad,approved_hash}' IS NOT NULL THEN
        act := jsonb_set(act, '{detail,ad,approved_hash}', to_jsonb(encode(sha256(convert_to(
          '{"v":1,"caption":' || to_json(act #>> '{detail,ad,caption}')::text
            || ',"media":' || to_json(act #>> '{detail,ad,media,url}')::text || '}',
          'UTF8')), 'hex')));
      END IF;
      UPDATE proposals SET action = act WHERE id = ask.id;
      -- The log keeps a hash of what a proposal says (hashProposalPayload), so
      -- the change is on it too: the same JSON, without the spaces jsonb prints.
      INSERT INTO decision_log (profile_id, actor, kind, ref_id, payload_hash)
      VALUES (ask.profile_id, 'system', 'proposal', ask.id::text, encode(sha256(convert_to(
        '{"kind":"proposal","proposal_id":"' || ask.id || '","profile_id":"' || ask.profile_id
          || '","status":"pending","decided_by":null,"rejection_reason":null,"detail":{"action":'
          || regexp_replace(act::text, '("(?:[^"\\]|\\.)*")|\s+', '\1', 'g')
          || ',"blocked_by_limit":'
          || coalesce(to_json(ask.blocked_by_limit)::text, 'null') || '}}',
        'UTF8')), 'hex'));
    END LOOP;

    UPDATE content_items ci
    SET body = replace(ci.body, was, says),
        disclosure = replace(ci.disclosure, was, says),
        provenance = CASE
          WHEN position(was IN coalesce(ci.provenance #>> '{media,label}', '')) > 0
          THEN jsonb_set(ci.provenance, '{media,label}',
                         to_jsonb(replace(ci.provenance #>> '{media,label}', was, says)))
          ELSE ci.provenance
        END
    WHERE ci.id = item.id AND ci.status = 'drafted';
  END LOOP;
END;
$$;
