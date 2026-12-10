-- A researcher role saved in workspace_research_settings must point at a provider the
-- workspace can actually use. Rows written before disconnects cleared these roles can
-- still name a provider with no credential, which blocked dossier research with
-- "Connect two different research providers" even when two other providers were connected.
-- Clear every stale role back to Automatic (NULL).
UPDATE workspace_research_settings SET primary_provider=NULL
WHERE primary_provider IS NOT NULL AND primary_provider!='perplexity'
  AND NOT EXISTS (SELECT 1 FROM workspace_ai_integrations w
    WHERE w.workspace_id=workspace_research_settings.workspace_id AND w.provider=workspace_research_settings.primary_provider);
UPDATE workspace_research_settings SET secondary_provider=NULL
WHERE secondary_provider IS NOT NULL AND secondary_provider!='perplexity'
  AND NOT EXISTS (SELECT 1 FROM workspace_ai_integrations w
    WHERE w.workspace_id=workspace_research_settings.workspace_id AND w.provider=workspace_research_settings.secondary_provider);
UPDATE workspace_research_settings SET primary_provider=NULL
WHERE primary_provider='perplexity'
  AND NOT EXISTS (SELECT 1 FROM workspace_service_integrations s
    WHERE s.workspace_id=workspace_research_settings.workspace_id AND s.provider='perplexity');
UPDATE workspace_research_settings SET secondary_provider=NULL
WHERE secondary_provider='perplexity'
  AND NOT EXISTS (SELECT 1 FROM workspace_service_integrations s
    WHERE s.workspace_id=workspace_research_settings.workspace_id AND s.provider='perplexity');
