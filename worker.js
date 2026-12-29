export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const method = request.method;

        const corsHeaders = {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
        };

        if (method === 'OPTIONS') {
            return new Response(null, { headers: corsHeaders });
        }

        // ── Safe KV helpers ──
        async function kvGet(key, defaultValue = null) {
            try {
                if (!env.SAFEBROWSER_KV) return defaultValue;
                const val = await env.SAFEBROWSER_KV.get(key);
                return val !== null ? val : defaultValue;
            } catch (e) {
                console.error('KV get error:', e.message);
                return defaultValue;
            }
        }

        async function kvPut(key, value) {
            try {
                if (!env.SAFEBROWSER_KV) return false;
                await env.SAFEBROWSER_KV.put(key, value);
                return true;
            } catch (e) {
                console.error('KV put error:', e.message);
                return false;
            }
        }

        // ═══════════════════════════════════════════════════════════
        // 1) POST /api/domains
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/api/domains' && method === 'POST') {
            try {
                const body = await request.json();

                let newEntries = [];
                if (body.blocked_sites && Array.isArray(body.blocked_sites)) {
                    newEntries = body.blocked_sites;
                } else if (body.domains && Array.isArray(body.domains)) {
                    newEntries = body.domains.map(d => ({
                        domain: String(d).toLowerCase().trim().replace(/^www\./, ''),
                        url: '',
                        title: '',
                        description: '',
                        timestamp: Date.now()
                    }));
                } else {
                    return jsonResponse({ ok: false, error: 'No domains provided' }, 400, corsHeaders);
                }

                if (newEntries.length === 0) {
                    return jsonResponse({ ok: false, error: 'Empty list' }, 400, corsHeaders);
                }

                newEntries.forEach(entry => {
                    if (entry && entry.domain) {
                        entry.domain = String(entry.domain).toLowerCase().trim().replace(/^www\./, '');
                    }
                });
                newEntries = newEntries.filter(e => e && e.domain && e.domain.length > 0);

                const pendingRaw = await kvGet('pending_domains', '[]');
                const pending = JSON.parse(pendingRaw);

                let merged = [...pending];
                for (const entry of newEntries) {
                    const exists = merged.find(item => {
                        if (typeof item === 'string') return item === entry.domain;
                        return item && item.domain === entry.domain;
                    });
                    if (!exists) {
                        merged.push(entry);
                    }
                }

                await kvPut('pending_domains', JSON.stringify(merged));

                if (ctx && ctx.waitUntil) {
                    ctx.waitUntil(classifyBackground(env, newEntries));
                }

                return jsonResponse({ ok: true, added: newEntries.length, total_pending: merged.length }, 200, corsHeaders);
            } catch (e) {
                return jsonResponse({ ok: false, error: e.message }, 500, corsHeaders);
            }
        }

        // ═══════════════════════════════════════════════════════════
        // 1.5) POST /api/unblock
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/api/unblock' && method === 'POST') {
            try {
                const body = await request.json();
                if (!body.domain) return jsonResponse({ ok: false }, 400, corsHeaders);
                const domain = String(body.domain).toLowerCase().trim().replace(/^www\./, '');

                const requestsRaw = await kvGet('unblock_requests', '[]');
                const requests = JSON.parse(requestsRaw);
                const merged = [...new Set([...requests, domain])];
                await kvPut('unblock_requests', JSON.stringify(merged));
                return jsonResponse({ ok: true }, 200, corsHeaders);
            } catch (e) {
                return jsonResponse({ ok: false, error: e.message }, 500, corsHeaders);
            }
        }

        // ═══════════════════════════════════════════════════════════
        // 2) GET /api/config
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/api/config' && method === 'GET') {
            const configRaw = await kvGet('config');
            let config = {
                version: '1.0.0',
                updated: new Date().toISOString(),
                blocked_domains: [],
                blocked_keywords: [],
                video_blocking: true,
                audio_blocking: true,
                dns_filter: 'family',
                shortcuts: []
            };
            if (configRaw) {
                try {
                    const parsed = JSON.parse(configRaw);
                    config = { ...config, ...parsed };
                } catch (e) { }
            }

            // Only return fields the Android app expects
            const publicConfig = {
                version: config.version || '1.0.0',
                updated: config.updated || new Date().toISOString(),
                blocked_domains: config.blocked_domains || [],
                blocked_keywords: config.blocked_keywords || [],
                video_blocking: config.video_blocking !== false,
                audio_blocking: config.audio_blocking !== false,
                full_mute: config.full_mute !== false,
                games_blocking: config.games_blocking !== false,
                ...(Array.isArray(config.game_domains) ? { game_domains: config.game_domains } : {}),
                game_url_prefixes: config.game_url_prefixes || [],
                dns_filter: config.dns_filter || 'family',
                shortcuts: config.shortcuts || []
            };

            return new Response(JSON.stringify(publicConfig), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }

        // ═══════════════════════════════════════════════════════════
        // 3) GET /admin
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/admin' && method === 'GET') {
            try {
                const password = url.searchParams.get('pw');
                const cookiePassword = getCookie(request, 'admin_pw');
                const adminPassword = env.ADMIN_PASSWORD || '';

                if (!adminPassword) {
                    return new Response(
                        '<h1 style="font-family:sans-serif;padding:40px;">⚠️ ADMIN_PASSWORD not set</h1>' +
                        '<p style="font-family:sans-serif;padding:0 40px;">Go to Worker Settings → Variables and secrets → Add ADMIN_PASSWORD</p>',
                        { status: 500, headers: { 'Content-Type': 'text/html' } }
                    );
                }

                if (password !== adminPassword && cookiePassword !== adminPassword) {
                    return new Response(loginPage(), { headers: { 'Content-Type': 'text/html' } });
                }

                const pendingRaw = await kvGet('pending_domains', '[]');
                const configRaw = await kvGet('config');
                const ignoredRaw = await kvGet('ignored_domains', '[]');
                const unblockReqsRaw = await kvGet('unblock_requests', '[]');
                const unblockReqs = JSON.parse(unblockReqsRaw);
                const pending = JSON.parse(pendingRaw);
                const ignored = JSON.parse(ignoredRaw);
                let config = configRaw ? JSON.parse(configRaw) : {
                    version: '1.0.0',
                    updated: new Date().toISOString(),
                    blocked_domains: [],
                    blocked_keywords: [],
                    video_blocking: true,
                    audio_blocking: true
                };

                // Migration: read separate KV stores and migrate if needed
                let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                let manualAllows = JSON.parse(await env.SAFEBROWSER_KV.get('manual_allows') || '[]');

                let updatedConfigOld = false;
                if (config.manual_blocks && config.manual_blocks.length > 0) {
                    manualBlocks = [...new Set([...manualBlocks, ...config.manual_blocks])];
                    delete config.manual_blocks;
                    updatedConfigOld = true;
                    await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                } else if (manualBlocks.length === 0) {
                    const fallback = ['youtube.com', 'facebook.com', 'tiktok.com', 'netflix.com', 'twitter.com', 'instagram.com', 'cricbuzz.com'];
                    manualBlocks = config.blocked_domains && config.blocked_domains.length > 0 ? [...config.blocked_domains] : fallback;
                    await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                }

                if (config.manual_allows && config.manual_allows.length > 0) {
                    manualAllows = [...new Set([...manualAllows, ...config.manual_allows])];
                    delete config.manual_allows;
                    updatedConfigOld = true;
                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));
                } else if (manualAllows.length === 0 && ignored && ignored.length > 0) {
                    manualAllows = [...ignored];
                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));
                }

                if (updatedConfigOld) {
                    await env.SAFEBROWSER_KV.put('config', JSON.stringify(config));
                }

                let aiCategories = JSON.parse(await env.SAFEBROWSER_KV.get('ai_categories') || '[]');
                if (aiCategories.length === 0) {
                    aiCategories = [
                        "EDUCATION", "GOVERNMENT", "NEWS", "TECHNOLOGY", "AI_TOOLS", "SEARCH_ENGINE",
                        "REFERENCE", "HEALTH", "FINANCE", "SHOPPING", "PRODUCTIVITY", "COMMUNICATION",
                        "SOCIAL_MEDIA", "FORUM_COMMUNITY", "VIDEO_STREAMING", "MUSIC_AUDIO",
                        "ENTERTAINMENT", "GAMING", "DATING", "GAMBLING", "ADULT_SEXUAL", "DRUGS",
                        "WEAPONS", "GRAPHIC_VIOLENCE", "HATE_EXTREMISM", "MALWARE_PHISHING",
                        "SCAM_FRAUD", "HACKING", "PIRACY", "ANONYMIZER", "PROXY_VPN",
                        "MALICIOUS_DOWNLOADS", "CRYPTOCURRENCY", "SPORTS", "TRAVEL", "FOOD_DINING",
                        "LIFESTYLE", "FASHION_BEAUTY", "REAL_ESTATE", "VEHICLES_AUTO", "ARTS_CULTURE",
                        "LITERATURE", "RELIGION_SPIRITUALITY", "HUMOR", "PERSONAL_BLOG", "WEATHER",
                        "JOBS_CAREERS", "KIDS", "SPAM", "PARKED_DOMAIN", "OTHER"
                    ];
                    await env.SAFEBROWSER_KV.put('ai_categories', JSON.stringify(aiCategories));
                }

                const classRaw = await kvGet('domain_classifications', '{}');
                const classifications = JSON.parse(classRaw);
                const policy = await getCategoryPolicy(env);

                const aiLogsRaw = await env.SAFEBROWSER_KV.get('ai_logs') || '[]';
                const aiLogs = JSON.parse(aiLogsRaw);
                const html = adminDashboard(pending, ignored, config, adminPassword, unblockReqs, classifications, policy, manualBlocks, manualAllows, aiCategories, aiLogs);
                return new Response(html, {
                    headers: {
                        'Content-Type': 'text/html',
                        'Set-Cookie': `admin_pw=${adminPassword}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`
                    }
                });
            } catch (e) {
                return new Response(`<h1>Dashboard Error</h1><pre>${escapeHtml(e.message)}\n${escapeHtml(e.stack)}</pre>`, {
                    status: 500,
                    headers: { 'Content-Type': 'text/html' }
                });
            }
        }

        // ═══════════════════════════════════════════════════════════
        // 4) POST /admin/action — WRAPPED IN FULL TRY-CATCH
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/admin/action' && method === 'POST') {
            try {
                const password = getCookie(request, 'admin_pw');
                const adminPassword = env.ADMIN_PASSWORD || '';
                if (!adminPassword || password !== adminPassword) {
                    return redirectToAdmin(url.origin);
                }

                const formData = await request.formData();
                const actionStr = formData.get('action');

                if (actionStr === 'clear_ai_logs') {
                    await env.SAFEBROWSER_KV.put('ai_logs', '[]');
                    return redirectToAdmin(url.origin, 'logs_cleared');
                }

                if (actionStr === 'force_scheduler') {
                    if (typeof runScheduler === 'function') {
                        // Await directly so the page waits to reload until the AI is finished,
                        // allowing the user to immediately see the updated list without manually refreshing.
                        await runScheduler(env, ctx);
                    }
                    return redirectToAdmin(url.origin, 'ai_started');
                }

                if (actionStr === 'add_domains') {
                    const domains = formData.getAll('domains');
                    if (!domains || domains.length === 0) return redirectToAdmin(url.origin);
                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    let pending = JSON.parse(await env.SAFEBROWSER_KV.get('pending_domains') || '[]');
                    const pendingSet = new Set(pending.map(p => typeof p === 'string' ? p : p.domain));

                    let added = 0;
                    for (let d of domains) {
                        const normalized = String(d).toLowerCase().trim().replace(/^www\./, '');
                        if (normalized) {
                            manualBlocks.push(normalized);
                            pendingSet.delete(normalized);
                            added++;
                        }
                    }
                    manualBlocks = [...new Set(manualBlocks)];
                    pending = pending.filter(p => pendingSet.has(typeof p === 'string' ? p : p.domain));

                    await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                    await env.SAFEBROWSER_KV.put('pending_domains', JSON.stringify(pending));
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'added', added);
                }

                if (actionStr === 'ignore_domains') {
                    const domains = formData.getAll('domains');
                    if (!domains || domains.length === 0) return redirectToAdmin(url.origin);
                    let manualAllows = JSON.parse(await env.SAFEBROWSER_KV.get('manual_allows') || '[]');
                    let pending = JSON.parse(await env.SAFEBROWSER_KV.get('pending_domains') || '[]');
                    const pendingSet = new Set(pending.map(p => typeof p === 'string' ? p : p.domain));

                    let added = 0;
                    for (let d of domains) {
                        const normalized = String(d).toLowerCase().trim().replace(/^www\./, '');
                        if (normalized) {
                            manualAllows.push(normalized);
                            pendingSet.delete(normalized);
                            added++;
                        }
                    }
                    manualAllows = [...new Set(manualAllows)];
                    pending = pending.filter(p => pendingSet.has(typeof p === 'string' ? p : p.domain));

                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));
                    await env.SAFEBROWSER_KV.put('pending_domains', JSON.stringify(pending));

                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    let updatedBlocks = false;
                    for (let d of domains) {
                        const normalized = String(d).toLowerCase().trim().replace(/^www\./, '');
                        if (manualBlocks.includes(normalized)) {
                            manualBlocks = manualBlocks.filter(b => b !== normalized);
                            updatedBlocks = true;
                        }
                    }
                    if (updatedBlocks) await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));

                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'added', added);
                }

                if (actionStr === 'clear_selected_pending') {
                    const domains = formData.getAll('domains');
                    if (!domains || domains.length === 0) return redirectToAdmin(url.origin);
                    let pending = JSON.parse(await env.SAFEBROWSER_KV.get('pending_domains') || '[]');
                    const pendingSet = new Set(pending.map(p => typeof p === 'string' ? p : p.domain));

                    for (let d of domains) {
                        const normalized = String(d).toLowerCase().trim().replace(/^www\./, '');
                        pendingSet.delete(normalized);
                    }
                    pending = pending.filter(p => pendingSet.has(typeof p === 'string' ? p : p.domain));

                    await env.SAFEBROWSER_KV.put('pending_domains', JSON.stringify(pending));
                    return redirectToAdmin(url.origin, 'removed', domains.length);
                }

                if (actionStr === 'add_manual_domain') {
                    const domain = formData.get('domain');
                    if (!domain || String(domain).trim().length === 0) return redirectToAdmin(url.origin);
                    const normalized = String(domain).toLowerCase().trim().replace(/^www\./, '');
                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    manualBlocks = [...new Set([...manualBlocks, normalized])];
                    await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'added', 1);
                }

                if (actionStr === 'remove_manual_domain') {
                    const domain = formData.get('domain');
                    if (!domain) return redirectToAdmin(url.origin);
                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    manualBlocks = manualBlocks.filter(d => d !== domain);
                    await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'removed', 1);
                }

                if (actionStr === 'add_manual_allow') {
                    const domain = formData.get('domain');
                    if (!domain || String(domain).trim().length === 0) return redirectToAdmin(url.origin);
                    const normalized = String(domain).toLowerCase().trim().replace(/^www\./, '');
                    let manualAllows = JSON.parse(await env.SAFEBROWSER_KV.get('manual_allows') || '[]');
                    manualAllows = [...new Set([...manualAllows, normalized])];
                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));

                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    if (manualBlocks.includes(normalized)) {
                        manualBlocks = manualBlocks.filter(d => d !== normalized);
                        await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                    }
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'added', 1);
                }

                if (actionStr === 'remove_manual_allow') {
                    const domain = formData.get('domain');
                    if (!domain) return redirectToAdmin(url.origin);
                    let manualAllows = JSON.parse(await env.SAFEBROWSER_KV.get('manual_allows') || '[]');
                    manualAllows = manualAllows.filter(d => d !== domain);
                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'removed', 1);
                }

                if (actionStr === 'add_custom_category') {
                    const catNameRaw = String(formData.get('category')).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                    const rule = String(formData.get('rule')); // "BLOCK" or "ALLOW"
                    if (catNameRaw && (rule === 'BLOCK' || rule === 'ALLOW')) {
                        let aiCategories = JSON.parse(await env.SAFEBROWSER_KV.get('ai_categories') || '[]');
                        if (!aiCategories.includes(catNameRaw)) {
                            aiCategories.push(catNameRaw);
                            await env.SAFEBROWSER_KV.put('ai_categories', JSON.stringify(aiCategories));
                        }
                        const policy = await getCategoryPolicy(env);
                        policy[catNameRaw] = rule;
                        await env.SAFEBROWSER_KV.put('category_policy', JSON.stringify(policy));
                        await rebuildEffectiveConfig(env);
                        return redirectToAdmin(url.origin, 'added', 1);
                    }
                    return redirectToAdmin(url.origin);
                }

                // --- LEGACY ENDPOINTS KEPT ALIVE ---
                if (actionStr === 'approve_unblock') {
                    const domain = String(formData.get('domain') || '').toLowerCase().trim();
                    const reqsRaw = await env.SAFEBROWSER_KV.get('unblock_requests') || '[]';
                    let reqs = JSON.parse(reqsRaw);
                    reqs = reqs.filter(d => d !== domain);
                    await env.SAFEBROWSER_KV.put('unblock_requests', JSON.stringify(reqs));

                    let manualAllows = JSON.parse(await env.SAFEBROWSER_KV.get('manual_allows') || '[]');
                    manualAllows = [...new Set([...manualAllows, domain])];
                    await env.SAFEBROWSER_KV.put('manual_allows', JSON.stringify(manualAllows));

                    let manualBlocks = JSON.parse(await env.SAFEBROWSER_KV.get('manual_blocks') || '[]');
                    if (manualBlocks.includes(domain)) {
                        manualBlocks = manualBlocks.filter(d => d !== domain);
                        await env.SAFEBROWSER_KV.put('manual_blocks', JSON.stringify(manualBlocks));
                    }
                    await rebuildEffectiveConfig(env);
                    return redirectToAdmin(url.origin, 'req_approved', 1);
                }

                if (actionStr === 'deny_unblock') {
                    const domain = String(formData.get('domain') || '').toLowerCase().trim();
                    const reqsRaw = await env.SAFEBROWSER_KV.get('unblock_requests') || '[]';
                    let reqs = JSON.parse(reqsRaw);
                    reqs = reqs.filter(d => d !== domain);
                    await env.SAFEBROWSER_KV.put('unblock_requests', JSON.stringify(reqs));
                    return redirectToAdmin(url.origin, 'req_denied', 1);
                }

                if (actionStr === 'update_keywords') {
                    const kws = formData.get('keywords');
                    const configRaw = await env.SAFEBROWSER_KV.get('config');
                    let config = configRaw ? JSON.parse(configRaw) : { version: '1.0.0', updated: new Date().toISOString() };
                    config.blocked_keywords = String(kws).split(',').map(s => s.trim().toLowerCase()).filter(s => s.length > 0);
                    config.updated = new Date().toISOString();
                    const parts = (config.version || '1.0.0').split('.');
                    parts[2] = (parseInt(parts[2] || '0') + 1).toString();
                    config.version = parts.join('.');
                    await env.SAFEBROWSER_KV.put('config', JSON.stringify(config));
                    return redirectToAdmin(url.origin, 'updated');
                }

                if (actionStr === 'update_shortcuts') {
                    const data = String(formData.get('shortcuts') || '');
                    let shortcuts = [];
                    data.split('\n').forEach(line => {
                        const parts = line.split(',');
                        if (parts.length >= 2) {
                            shortcuts.push({ name: parts[0].trim(), url: parts[1].trim() });
                        }
                    });
                    const configRaw = await env.SAFEBROWSER_KV.get('config');
                    let config = configRaw ? JSON.parse(configRaw) : { version: '1.0.0', updated: new Date().toISOString() };
                    config.shortcuts = shortcuts;
                    config.updated = new Date().toISOString();
                    const parts = (config.version || '1.0.0').split('.');
                    parts[2] = (parseInt(parts[2] || '0') + 1).toString();
                    config.version = parts.join('.');
                    await env.SAFEBROWSER_KV.put('config', JSON.stringify(config));
                    return redirectToAdmin(url.origin, 'updated');
                }

                if (actionStr === 'update_toggles') {
                    const video = formData.get('video_blocking') === 'on';
                    const audio = formData.get('audio_blocking') === 'on';
                    const dns_filter = formData.get('dns_filter') || 'family';
                    const configRaw = await env.SAFEBROWSER_KV.get('config');
                    let config = configRaw ? JSON.parse(configRaw) : { version: '1.0.0', updated: new Date().toISOString() };
                    config.video_blocking = video;
                    config.audio_blocking = audio;
                    config.full_mute = formData.get('full_mute') === 'on';
                    config.games_blocking = formData.get('games_blocking') === 'on';
                    config.dns_filter = dns_filter;
                    config.updated = new Date().toISOString();
                    const parts = (config.version || '1.0.0').split('.');
                    parts[2] = (parseInt(parts[2] || '0') + 1).toString();
                    config.version = parts.join('.');
                    await env.SAFEBROWSER_KV.put('config', JSON.stringify(config));
                    return redirectToAdmin(url.origin, 'updated');
                }

                if (actionStr === 'update_policy') {
                    const category = String(formData.get('category'));
                    const rule = String(formData.get('rule')); // "BLOCK" or "ALLOW"
                    if (category && (rule === 'BLOCK' || rule === 'ALLOW')) {
                        const policy = await getCategoryPolicy(env);
                        policy[category] = rule;
                        await env.SAFEBROWSER_KV.put('category_policy', JSON.stringify(policy));
                        await rebuildEffectiveConfig(env);
                        return redirectToAdmin(url.origin, 'updated');
                    }
                    return redirectToAdmin(url.origin);
                }

                if (actionStr === 'remove_classification') {
                    const dom = String(formData.get('domain')).toLowerCase();
                    const classRaw = await env.SAFEBROWSER_KV.get('domain_classifications') || '{}';
                    const classifications = JSON.parse(classRaw);
                    if (classifications[dom]) {
                        delete classifications[dom];
                        await env.SAFEBROWSER_KV.put('domain_classifications', JSON.stringify(classifications));
                        await rebuildEffectiveConfig(env);
                        return redirectToAdmin(url.origin, 'removed');
                    }
                    return redirectToAdmin(url.origin);
                }

                return redirectToAdmin(url.origin);
            } catch (e) {
                // Return the actual error so we can debug
                return new Response(
                    `<h1>Action Error</h1><p><strong>${escapeHtml(e.message)}</strong></p><pre>${escapeHtml(e.stack || '')}</pre>`,
                    { status: 500, headers: { 'Content-Type': 'text/html' } }
                );
            }
        }

        // ═══════════════════════════════════════════════════════════
        // 5) ROOT → /admin
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/' || url.pathname === '') {
            return Response.redirect(url.origin + '/admin', 302);
        }

        // ═══════════════════════════════════════════════════════════
        // 6) /debug
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/debug') {
            const hasKv = !!env.SAFEBROWSER_KV;
            const hasPassword = !!env.ADMIN_PASSWORD;
            let kvTest = 'not tested';
            if (hasKv) {
                try {
                    await env.SAFEBROWSER_KV.put('_test_', 'ok');
                    const testVal = await env.SAFEBROWSER_KV.get('_test_');
                    kvTest = testVal === 'ok' ? 'working' : 'read mismatch';
                    await env.SAFEBROWSER_KV.delete('_test_');
                } catch (e) {
                    kvTest = 'error: ' + e.message;
                }
            }
            return jsonResponse({
                status: 'ok',
                kv_bound: hasKv,
                kv_test: kvTest,
                password_set: hasPassword,
                timestamp: new Date().toISOString()
            }, 200, corsHeaders);
        }

        // ═══════════════════════════════════════════════════════════
        // 7) /health
        // ═══════════════════════════════════════════════════════════
        if (url.pathname === '/health') {
            return jsonResponse({ status: 'ok', timestamp: new Date().toISOString() }, 200, corsHeaders);
        }

        return new Response('Not Found', { status: 404 });
    },

    async scheduled(event, env, ctx) {
        await runScheduler(env, ctx);
    }
};
// ── Helpers ──────────────────────────────────────────────────

function jsonResponse(data, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...extraHeaders }
    });
}

function redirectToAdmin(origin, action = '', count = 0) {
    const params = action ? `?msg=${action}&count=${count}` : '';
    return Response.redirect(origin + '/admin' + params, 302);
}

function getCookie(request, name) {
    const cookieHeader = request.headers.get('Cookie');
    if (!cookieHeader) return null;
    const match = cookieHeader.match(new RegExp(`(?:^|;\s*)${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
}

function bumpVersion(version) {
    const parts = (version || '1.0.0').split('.');
    parts[2] = (parseInt(parts[2] || '0') + 1).toString();
    return parts.join('.');
}

function escapeHtml(text) {
    if (text == null) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ── Login Page ──────────────────────────────────────────────

function loginPage() {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SafeBrowser Admin - Login</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .login-card {
      background: white;
      padding: 40px;
      border-radius: 16px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      width: 100%;
      max-width: 400px;
      text-align: center;
    }
    .login-card h1 { color: #333; margin-bottom: 8px; font-size: 24px; }
    .login-card p { color: #888; margin-bottom: 30px; font-size: 14px; }
    .lock-icon { font-size: 48px; margin-bottom: 20px; }
    input[type="password"] {
      width: 100%;
      padding: 14px 18px;
      border: 2px solid #e0e0e0;
      border-radius: 10px;
      font-size: 16px;
      margin-bottom: 20px;
    }
    input[type="password"]:focus { outline: none; border-color: #667eea; }
    button {
      width: 100%;
      padding: 14px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      border-radius: 10px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { transform: translateY(-1px); box-shadow: 0 8px 20px rgba(102,126,234,0.4); }
  </style>
</head>
<body>
  <div class="login-card">
    <div class="lock-icon">🔒</div>
    <h1>SafeBrowser Admin</h1>
    <p>Enter your admin password to continue</p>
    <form method="GET" action="/admin">
      <input type="password" name="pw" placeholder="Admin password" required autofocus>
      <button type="submit">Enter Dashboard</button>
    </form>
  </div>
</body>
</html>`;
}

// ── Admin Dashboard ─────────────────────────────────────────

function adminDashboard(pending, ignored, config, adminPassword, unblockReqs = [], classifications = {}, policy = {}, manualBlocks = [], manualAllows = [], aiCategories = [], aiLogs = []) {
    const blockedDomains = config.blocked_domains || [];
    const blockedKeywords = config.blocked_keywords || [];
    const videoBlocking = config.video_blocking !== false;
    const audioBlocking = config.audio_blocking !== false;
    const version = config.version || '1.0.0';
    const updated = config.updated || 'Never';

    // Set of effectively blocked domains
    const effectiveBlockedSet = new Set(blockedDomains.map(d => d.toLowerCase()));

    // Manual sets
    const manualBlockSet = new Set(manualBlocks.map(d => d.toLowerCase()));
    const manualAllowSet = new Set(manualAllows.map(d => d.toLowerCase()));
    const ignoredSet = new Set(ignored.map(d => d.toLowerCase())); // legacy



    const filteredPending = pending.filter(d => {
        const lower = (typeof d === 'string' ? d : (d && d.domain ? d.domain : '')).toLowerCase();
        const title = (typeof d === 'string' ? '' : (d && d.title ? d.title : '')).toLowerCase();
        if (title.includes('access blocked') || title === 'blocked' || lower.includes('extension://')) return false;
        return lower && !classifications[lower] && !manualBlockSet.has(lower) && !manualAllowSet.has(lower) && !ignoredSet.has(lower) && !effectiveBlockedSet.has(lower);
    });

    const pendingList = filteredPending.map((item) => {
        const dom = typeof item === 'string' ? item : (item.domain || '');
        const title = typeof item === 'string' ? '' : (item.title || '');
        const desc = typeof item === 'string' ? '' : (item.description || '');
        const attempts = typeof item === 'string' ? 0 : (item.attempts || 0);
        const lastResult = typeof item === 'string' ? null : (item.lastResult || null);

        let tagsHtml = '';
        if (attempts > 0) tagsHtml += `<span style="font-size:10px; background:#fef3c7; color:#d97706; padding:2px 6px; border-radius:10px; margin-left:6px; white-space:nowrap;">${attempts} attempts</span>`;
        if (lastResult === "LOW_CONFIDENCE") tagsHtml += `<span style="font-size:10px; background:#fee2e2; color:#ef4444; padding:2px 6px; border-radius:10px; margin-left:6px; white-space:nowrap;">Low Confidence</span>`;

        const titleHtml = title ? `<div style="font-size: 12px; color: #6b7280; margin-top: 4px; font-weight: 500;">${escapeHtml(title)}</div>` : '';
        const descHtml = desc ? `<div style="font-size: 11px; color: #9ca3af; margin-top: 2px; font-style: italic;">${escapeHtml(desc)}</div>` : '';
        return `
    <div class="domain-row">
      <label class="checkbox-label" style="align-items: flex-start; width:100%;">
        <input type="checkbox" name="domains" value="${escapeHtml(dom)}" style="margin-top: 4px;">
        <div style="display:flex; flex-direction:column; max-width: 90%;">
            <div style="display:flex; align-items:center; flex-wrap:wrap;">
              <span class="domain-name" style="word-break: break-all;">${escapeHtml(dom)}</span>
              ${tagsHtml}
            </div>
            ${titleHtml}
            ${descHtml}
        </div>
      </label>
      <button type="button" class="btn-secondary btn-small" onclick="openDataModal('${escapeHtml(dom)}', '${escapeHtml(title).replace(/'/g, "\\'")}', '${escapeHtml(desc).replace(/'/g, "\\'")}', '${item.aiReason ? escapeHtml(item.aiReason).replace(/'/g, "\\'") : ''}')" style="align-self: flex-start; margin-top:2px; flex-shrink:0;">Data</button>
    </div>`;
    }).join('');

    const manualBlockListHtml = manualBlocks.map(d => `<div style="display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid #f3f4f6;"><span>${escapeHtml(d)}</span><form method="POST" action="/admin/action" style="margin:0;"><input type="hidden" name="action" value="remove_manual_domain"><input type="hidden" name="domain" value="${escapeHtml(d)}"><button type="submit" class="btn-danger" style="padding:4px 8px; font-size:11px;">Remove</button></form></div>`).join('');

    const manualAllowListHtml = manualAllows.map(d => `
    <div class="domain-row">
      <span class="domain-name">${escapeHtml(d)}</span>
      <form method="POST" action="/admin/action" style="margin:0;">
        <input type="hidden" name="action" value="remove_manual_allow">
        <input type="hidden" name="domain" value="${escapeHtml(d)}">
        <button type="submit" class="btn-danger btn-small">Remove</button>
      </form>
    </div>`).join('');

    const policyCardsHtml = aiCategories.map(cat => {
        const currentRule = policy[cat] || (["ADULT_SEXUAL", "DRUGS", "WEAPONS", "GRAPHIC_VIOLENCE", "HATE_EXTREMISM", "MALWARE_PHISHING", "SCAM_FRAUD", "GAMBLING", "DATING"].includes(cat) ? "BLOCK" : "ALLOW");
        const isBlock = currentRule === "BLOCK";

        return `
        <div class="policy-card">
            <div class="policy-cat-name">${escapeHtml(cat.replace(/_/g, ' '))}</div>
            <div class="policy-toggle">
                <form method="POST" action="/admin/action" style="display:inline;">
                    <input type="hidden" name="action" value="update_policy">
                    <input type="hidden" name="category" value="${escapeHtml(cat)}">
                    <input type="hidden" name="rule" value="ALLOW">
                    <button type="submit" class="btn-toggle ${!isBlock ? 'active-allow' : ''}">ALLOW</button>
                </form>
                <form method="POST" action="/admin/action" style="display:inline;">
                    <input type="hidden" name="action" value="update_policy">
                    <input type="hidden" name="category" value="${escapeHtml(cat)}">
                    <input type="hidden" name="rule" value="BLOCK">
                    <button type="submit" class="btn-toggle ${isBlock ? 'active-block' : ''}">BLOCK</button>
                </form>
            </div>
        </div>`;
    }).join('');

    // Pre-build classifications grouped by category
    const classGrouped = {};
    for (const [dom, meta] of Object.entries(classifications)) {
        const cat = meta.category || "UNKNOWN";
        if (!classGrouped[cat]) classGrouped[cat] = [];
        classGrouped[cat].push({ domain: dom, ...meta });
    }

    // Classifications view
    const classCategories = Object.keys(classGrouped).sort();
    let classOptionsHtml = '<option value="ALL">-- Show All Categories --</option>';
    let classListHtml = '';

    classCategories.forEach(cat => {
        classOptionsHtml += `<option value="${escapeHtml(cat)}">${escapeHtml(cat)} (${classGrouped[cat].length})</option>`;

        classGrouped[cat].forEach(c => {
            const ctitle = c.title ? String(c.title).toLowerCase() : '';
            if (ctitle.includes('access blocked') || c.domain.includes('extension://')) return;
            if (manualBlockSet.has(c.domain.toLowerCase()) || c.domain.toLowerCase().includes('extension://')) return;
            const isBlocked = effectiveBlockedSet.has(c.domain.toLowerCase()) ? '<span class="badge badge-block">BLOCKED</span>' : '<span class="badge badge-allow">ALLOWED</span>';
            classListHtml += `
            <div class="domain-row class-row" data-category="${escapeHtml(cat)}">
                <div style="display:flex; flex-direction:column;">
                    <span class="domain-name" style="word-break: break-all;">${escapeHtml(c.domain)} ${isBlocked}</span>
                    <div style="font-size: 11px; color: #6b7280; margin-top: 2px;">
                        <strong>${escapeHtml(cat)}</strong> | Conf: ${(c.confidence * 100).toFixed(0)}%
                        <br/><i style="color:#9ca3af">${escapeHtml(c.reason || '')}</i>
                    </div>
                </div>
                <form method="POST" action="/admin/action" style="margin:0;">
                    <input type="hidden" name="action" value="remove_classification">
                    <input type="hidden" name="domain" value="${escapeHtml(c.domain)}">
                    <button type="submit" class="btn-danger btn-small">Delete</button>
                </form>
            </div>`;
        });
    });

    const unblockReqsHtml = unblockReqs.map(req => {
        const isObj = typeof req === 'object' && req !== null;
        const reqDomain = isObj ? req.domain : req;
        const reqTime = isObj && req.time ? `<span class="local-time" data-time="${new Date(req.time).toISOString()}"></span>` : 'Legacy request';
        const reqReason = isObj && req.reason ? req.reason : 'No reason provided';
        const reqEmail = isObj && req.email ? req.email : 'No email provided';
        return `
    <div class="domain-row" style="flex-direction:column; align-items:flex-start;">
      <div style="display:flex; justify-content:space-between; width:100%; margin-bottom:8px;">
        <span class="domain-name">${escapeHtml(reqDomain)}</span>
        <span style="font-size:12px; color:#888;">${reqTime}</span>
      </div>
      <div style="font-size:13px; margin-bottom:10px; background:#f9fafb; padding:8px; border-radius:6px; border:1px solid #e5e7eb; width:100%;">
        <strong>Reason:</strong> ${escapeHtml(reqReason)}<br>
        <strong>Email:</strong> ${escapeHtml(reqEmail)}
      </div>
      <div style="display:flex; gap:10px;">
        <form method="POST" action="/admin/action" style="margin:0;">
          <input type="hidden" name="action" value="approve_unblock">
          <input type="hidden" name="domain" value="${escapeHtml(reqDomain)}">
          <button type="submit" class="btn-primary btn-small">Approve & Allow</button>
        </form>
        <form method="POST" action="/admin/action" style="margin:0;">
          <input type="hidden" name="action" value="deny_unblock">
          <input type="hidden" name="domain" value="${escapeHtml(reqDomain)}">
          <button type="submit" class="btn-danger btn-small">Deny</button>
        </form>
      </div>
    </div>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SafeBrowser Dashboard</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f3f4f6; color: #1f2937; padding: 20px; }
    .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px 30px; border-radius: 12px; margin-bottom: 20px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); display: flex; justify-content: space-between; align-items: center; }
    .header h1 { font-size: 24px; font-weight: 700; }
    .stats { font-size: 14px; opacity: 0.9; margin-top: 5px; }
    
    .grid { display: grid; grid-template-columns: 1fr; gap: 20px; }
    @media(min-width: 1024px) { .grid { grid-template-columns: 1fr 1fr; } }
    @media(min-width: 1440px) { .grid { grid-template-columns: 1fr 1fr 1fr; } }
    
    .card { background: white; border-radius: 12px; box-shadow: 0 2px 4px rgba(0,0,0,0.05); overflow: hidden; display: flex; flex-direction: column;}
    .card-header { padding: 16px 20px; border-bottom: 1px solid #f3f4f6; background: #fafafa; display: flex; justify-content: space-between; align-items: center; }
    .card-header h2 { font-size: 16px; font-weight: 600; color: #374151; }
    .badge { background: #e5e7eb; padding: 4px 8px; border-radius: 20px; font-size: 12px; font-weight: 600; color: #4b5563; }
    .badge-block { background: #fee2e2; color: #991b1b; }
    .badge-allow { background: #d1fae5; color: #065f46; }
    
    .card-body { padding: 20px; max-height: 500px; overflow-y: auto; flex: 1;}
    .domain-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid #f3f4f6; }
    .domain-row:last-child { border-bottom: none; }
    .domain-name { font-weight: 500; font-size: 14px; color: #111827; }
    
    .checkbox-label { display: flex; align-items: center; gap: 10px; cursor: pointer; flex: 1; }
    
    button { padding: 8px 16px; border-radius: 6px; font-size: 13px; font-weight: 500; cursor: pointer; border: none; transition: all 0.2s; }
    .btn-primary { background: #667eea; color: white; }
    .btn-primary:hover { background: #5a67d8; }
    .btn-secondary { background: #e5e7eb; color: #374151; }
    .btn-secondary:hover { background: #d1d5db; }
    .btn-danger { background: #fee2e2; color: #dc2626; }
    .btn-danger:hover { background: #fecaca; }
    .btn-small { padding: 6px 12px; font-size: 12px; }
    
    input[type="text"] { width: 100%; padding: 10px 14px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 14px; margin-bottom: 10px; }
    input[type="text"]:focus { outline: none; border-color: #667eea; ring: 2px solid #e0e7ff; }
    select { width: 100%; padding: 10px 14px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 14px; margin-bottom: 10px; background: white;}
    
    .toast { position: fixed; bottom: 20px; right: 20px; background: #10b981; color: white; padding: 12px 24px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); transform: translateY(100px); opacity: 0; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); }
    .toast.show { transform: translateY(0); opacity: 1; }

    /* Policy Toggles */
    .policy-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .policy-card { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; display: flex; justify-content: space-between; align-items: center;}
    .policy-cat-name { font-weight: 600; font-size: 12px; color: #374151; }
    .policy-toggle { display: flex; gap: 4px; background: #e5e7eb; padding: 3px; border-radius: 6px; }
    .btn-toggle { padding: 4px 10px; font-size: 11px; border-radius: 4px; background: transparent; color: #6b7280; font-weight: 600; }
    .btn-toggle.active-block { background: #ef4444; color: white; box-shadow: 0 1px 2px rgba(0,0,0,0.1); }
    .btn-toggle.active-allow { background: #10b981; color: white; box-shadow: 0 1px 2px rgba(0,0,0,0.1); }

    /* Modal */
    .modal-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; transition: opacity 0.2s; z-index: 50;}
    .modal-overlay.active { opacity: 1; pointer-events: auto; }
    .modal-content { background: white; padding: 24px; border-radius: 12px; width: 90%; max-width: 500px; transform: scale(0.95); transition: transform 0.2s; }
    .modal-overlay.active .modal-content { transform: scale(1); }
    .modal-title { font-size: 18px; font-weight: 600; margin-bottom: 16px; border-bottom: 1px solid #e5e7eb; padding-bottom: 12px; }
  </style>
</head>
<body>

  <div class="header">
    <div>
      <h1>🛡️ SafeBrowser Admin</h1>
      <div class="stats">Effective Config v${escapeHtml(version)} • Last compiled: <span class="local-time" data-time="${new Date(updated).toISOString()}"></span></div>
    </div>
    <form method="POST" action="/admin/action" style="margin:0;">
      <input type="hidden" name="action" value="update_config">
      <button type="submit" class="btn-primary" style="background: rgba(255,255,255,0.2); border: 1px solid rgba(255,255,255,0.4);">Trigger Manual Rebuild</button>
    </form>
  </div>

  <div class="grid">
    
    <!-- AI Category Policies -->
    <div class="card" style="grid-column: 1 / -1;">
      <div class="card-header">
        <h2>🧠 AI Category Policies</h2>
        <span class="badge" style="background:#e0e7ff; color:#4f46e5;">Auto-blocks based on AI</span>
      </div>
      <div class="card-body">
        <p style="font-size:13px; color:#6b7280; margin-bottom:15px;">Configure the default action for each category. When the AI classifies an unknown domain, it checks these rules.</p>
        <div style="margin-bottom:15px; padding-bottom:15px; border-bottom:1px solid #eee;">
                  <form method="POST" action="/admin/action" style="display:flex; gap:10px;">
                      <input type="hidden" name="action" value="add_custom_category">
                      <input type="text" name="category" placeholder="CUSTOM_CATEGORY" required style="margin:0; flex-grow:1; padding:8px;">
                      <select name="rule" style="width:auto; padding:8px; margin:0;">
                          <option value="BLOCK">Default: BLOCK</option>
                          <option value="ALLOW">Default: ALLOW</option>
                      </select>
                      <button type="submit" class="btn-primary">Add</button>
                  </form>
              </div>
              <div class="policy-grid">
            ${policyCardsHtml}
        </div>
      </div>
    </div>

    <!-- Domain Classifications -->
    <div class="card">
      <div class="card-header">
        <h2>🤖 AI Classifications</h2>
        <span class="badge">${Object.keys(classifications).length} domains</span>
      </div>
      <div class="card-body">
        <select id="classFilter" onchange="filterClassifications()">
            ${classOptionsHtml}
        </select>
        <div id="classList">
            ${classListHtml || '<div style="color:#888; font-size:14px; text-align:center; padding:20px;">No domains classified yet</div>'}
        </div>
      </div>
    </div>

    <!-- App Settings -->
    <div class="card" style="margin-bottom: 20px;">
      <div class="card-header">
        <h2>⚙️ App Settings</h2>
      </div>
      <div class="card-body">
        <form method="POST" action="/admin/action" style="display:flex; flex-direction:column; gap:15px; padding: 20px;">
          <input type="hidden" name="action" value="update_toggles">
          
          <label style="display:flex; align-items:center; font-size:14px; cursor:pointer;">
            <input type="checkbox" name="video_blocking" style="margin-right:8px;" ${videoBlocking ? 'checked' : ''}>
            Enable Video Blocking
          </label>
          
          <label style="display:flex; align-items:center; font-size:14px; cursor:pointer;">
            <input type="checkbox" name="audio_blocking" style="margin-right:8px;" ${audioBlocking ? 'checked' : ''}>
            Enable Audio Blocking
          </label>

          <label style="display:flex; align-items:center; font-size:14px; cursor:pointer;">
            <input type="checkbox" name="full_mute" style="margin-right:8px;" ${config.full_mute !== false ? 'checked' : ''}>
            Mute All Browser Tabs (independent of audio blocking)
          </label>

          <label style="display:flex; align-items:center; font-size:14px; cursor:pointer;">
            <input type="checkbox" name="games_blocking" style="margin-right:8px;" ${config.games_blocking !== false ? 'checked' : ''}>
            Block Recognized Game Components (keep pages accessible)
          </label>

          <label style="display:flex; flex-direction:column; font-size:14px;">
            <span style="margin-bottom:5px; font-weight:600;">DNS Filter Mode</span>
            <select name="dns_filter" style="padding:8px; border:1px solid #ccc; border-radius:6px; max-width:300px;">
              <option value="family" ${config.dns_filter === 'family' || !config.dns_filter ? 'selected' : ''}>CleanBrowsing Family</option>
              <option value="adult" ${config.dns_filter === 'adult' ? 'selected' : ''}>CleanBrowsing Adult</option>
              <option value="none" ${config.dns_filter === 'none' ? 'selected' : ''}>None (Disabled)</option>
            </select>
          </label>
          
          <button type="submit" class="btn-primary" style="max-width:200px; margin-top:5px;">Save Settings</button>
        </form>
      </div>
    </div>

    <!-- AI Logs -->
    <div class="card" style="margin-bottom: 20px;">
      <div class="card-header" style="display:flex; justify-content:space-between; align-items:center;">
        <h2>🤖 AI Activity Log</h2>
        <form method="POST" action="/admin/action" style="margin:0;">
          <input type="hidden" name="action" value="clear_ai_logs">
          <button type="submit" class="btn-danger btn-small">Clear Logs</button>
        </form>
      </div>
      <div class="card-body" style="padding:0; max-height: 400px; overflow-y: auto;">
        ${aiLogs.length === 0 ? '<div style="padding:20px; text-align:center; color:#888;">No AI runs logged yet.</div>' : ''}
        ${aiLogs.map(log => {
        const time = `<span class="local-time" data-time="${new Date(log.timestamp).toISOString()}"></span>`;
        let errHtml = log.error ? `<div style="color:#ef4444; font-size:11px; margin-top:4px;">Error: ${escapeHtml(log.error)}</div>` : '';
        return `
            <div style="padding: 15px; border-bottom: 1px solid #f3f4f6;">
                <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                    <strong style="font-size:14px;">${escapeHtml(log.trigger)}</strong>
                    <span style="font-size:12px; color:#6b7280;">${time}</span>
                </div>
                <div style="display:flex; gap:15px; font-size:13px; color:#4b5563;">
                    <span>Domains Processed: <strong>${log.domainsCount}</strong></span>
                    <span style="color:#10b981;">Success: ${log.successCount}</span>
                    <span style="color:#ef4444;">Low Conf: ${log.lowConfCount}</span>
                </div>
                ${errHtml}
                ${log.results && log.results.length > 0 ? `
                <details style="margin-top: 10px; font-size: 12px; background: #f9fafb; padding: 8px; border-radius: 6px; border: 1px solid #e5e7eb;">
                    <summary style="cursor:pointer; color:#4b5563; font-weight:500;">View Detailed Results (${log.results.length})</summary>
                    <div style="margin-top: 8px; max-height: 200px; overflow-y: auto;">
                        <table style="width:100%; border-collapse:collapse; text-align:left;">
                            <thead>
                                <tr style="border-bottom:1px solid #e5e7eb;">
                                    <th style="padding:4px;">Domain</th>
                                    <th style="padding:4px;">Category</th>
                                    <th style="padding:4px;">Conf</th>
                                    <th style="padding:4px;">Reason</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${log.results.map(r => `
                                <tr style="border-bottom:1px solid #f3f4f6;">
                                    <td style="padding:4px; max-width:120px; word-break:break-all;"><strong>${escapeHtml(r.domain || '')}</strong></td>
                                    <td style="padding:4px;">${escapeHtml(r.category || '')}</td>
                                    <td style="padding:4px; ${r.confidence < 0.85 ? 'color:#ef4444;' : 'color:#10b981;'}">${((r.confidence || 0) * 100).toFixed(0)}%</td>
                                    <td style="padding:4px; color:#6b7280; font-style:italic;">${escapeHtml(r.reason || '')}</td>
                                </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>
                </details>` : ''}
            </div>
            `;
    }).join('')}
      </div>
    </div>
    
    <!-- Pending Domains -->
    <div class="card">
      <div class="card-header" style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <h2 style="display:inline-block; margin:0; margin-right:10px;">📥 Pending AI Analysis</h2>
          <span class="badge">${filteredPending.length} waiting</span>
        </div>
        <form method="POST" action="/admin/action" style="margin:0;">
          <input type="hidden" name="action" value="force_scheduler">
          <button type="submit" class="btn-primary btn-small">Force Run AI</button>
        </form>
      </div>
      <div class="card-body" style="padding:0;">
        <form method="POST" action="/admin/action" id="pendingForm" style="height:100%; display:flex; flex-direction:column;">
          <div style="padding:15px; border-bottom:1px solid #f3f4f6; background:#f9fafb; display:flex; gap:10px;">
            <button type="button" class="btn-secondary" onclick="selectAll()">Select All</button>
            <button type="submit" name="action" value="add_domains" class="btn-danger" style="flex:1;">Force Block</button>
            <button type="submit" name="action" value="ignore_domains" class="btn-primary" style="flex:1;">Force Allow</button>
            <button type="submit" name="action" value="clear_selected_pending" class="btn-secondary" style="flex:1;">Remove</button>
          </div>
          <div style="padding:20px; overflow-y:auto; flex:1;">
            ${pendingList || '<div style="color:#888; font-size:14px; text-align:center; padding:20px;">No pending domains</div>'}
          </div>
        </form>
      </div>
    </div>

    <!-- Manual Blocks -->
    <div class="card">
      <div class="card-header">
        <h2>⛔ Manual Blocks</h2>
        <span class="badge-block">${manualBlocks.length} forced blocks</span>
      </div>
      <div class="card-body">
        <form method="POST" action="/admin/action" style="margin-bottom: 20px; display:flex; gap:10px;">
          <input type="hidden" name="action" value="add_manual_domain">
          <input type="text" name="domain" placeholder="example.com" required style="margin:0;">
          <button type="submit" class="btn-primary">Add Block</button>
        </form>
        ${manualBlockListHtml || '<div style="color:#888; font-size:14px; text-align:center; padding:20px;">No manual blocks</div>'}
      </div>
    </div>
    
    <!-- Manual Allows -->
      <div class="card">
        <div class="card-header">
          <h2>✅ Manual Allows</h2>
          <span class="badge-allow">${manualAllows.length} forced allows</span>
        </div>
        <div class="card-body">
          <form method="POST" action="/admin/action" style="margin-bottom: 20px; display:flex; gap:10px;">
            <input type="hidden" name="action" value="add_manual_allow">
            <input type="text" name="domain" placeholder="example.com" required style="margin:0;">
            <button type="submit" class="btn-primary">Add Allow</button>
          </form>
          <div style="max-height:300px; overflow-y:auto;">
              ${manualAllowListHtml || '<div style="color:#888; font-size:14px; text-align:center; padding:20px;">No manual allows</div>'}
          </div>
        </div>
      </div>

      <!-- Unblock Requests -->
    <div class="card">
      <div class="card-header">
        <h2>🔓 Unblock Requests</h2>
        <span class="badge">${unblockReqs.length} pending</span>
      </div>
      <div class="card-body">
        ${unblockReqsHtml || '<div style="color:#888; font-size:14px; text-align:center; padding:20px;">No unblock requests</div>'}
      </div>
    </div>

  </div>

  <div id="toast" class="toast">Action completed successfully</div>

  <!-- Modal -->
  <div class="modal-overlay" id="dataModal">
    <div class="modal-content">
      <div class="modal-title" id="modalDom">Domain Name</div>
      <div style="font-size:13px; margin-bottom:10px;"><strong>Title:</strong> <span id="modalTitle" style="color:#4b5563;"></span></div>
      <div style="font-size:13px; margin-bottom:20px;"><strong>Description:</strong> <span id="modalDesc" style="color:#4b5563;"></span></div>
      <div id="modalReasonBlock" style="font-size:13px; margin-bottom:20px; display:none; padding:8px; background:#fef2f2; color:#b91c1c; border-radius:6px; border:1px solid #fca5a5;"><strong>AI Reason:</strong> <span id="modalReason"></span></div>
      <button class="btn-secondary" style="width:100%;" onclick="closeDataModal()">Close</button>
    </div>
  </div>

  <script>
    const params = new URLSearchParams(window.location.search);
    const msg = params.get('msg');
    if (msg) {
      const toast = document.getElementById('toast');
      const count = params.get('count');
      if (msg === 'added') toast.textContent = 'Added ' + count + ' domains to list';
      else if (msg === 'updated') toast.textContent = 'Policy updated successfully';
        else if (msg === 'ai_started') toast.textContent = 'AI Classification Started';
        else if (msg === 'logs_cleared') toast.textContent = 'AI logs cleared successfully';
      else if (msg === 'removed') toast.textContent = 'Removed successfully';
      else if (msg === 'approved') toast.textContent = 'Unblock request approved';
      else if (msg === 'denied') toast.textContent = 'Unblock request denied';
      
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3000);
      window.history.replaceState({}, document.title, '/admin');
    }

    function filterClassifications() {
        const cat = document.getElementById('classFilter').value;
        const rows = document.querySelectorAll('.class-row');
        rows.forEach(row => {
            if (cat === 'ALL' || row.dataset.category === cat) {
                row.style.display = 'flex';
            } else {
                row.style.display = 'none';
            }
        });
    }

    function openDataModal(dom, title, desc, reason) {
      document.getElementById('modalDom').textContent = dom || 'N/A';
      document.getElementById('modalTitle').textContent = title || 'No Title Available';
      document.getElementById('modalDesc').textContent = desc || 'No Description Available';
      const reasonEl = document.getElementById('modalReasonBlock');
      if (reason) {
          reasonEl.style.display = 'block';
          document.getElementById('modalReason').textContent = reason;
      } else {
          reasonEl.style.display = 'none';
      }
      document.getElementById('dataModal').classList.add('active');
    }
    function closeDataModal() {
      document.getElementById('dataModal').classList.remove('active');
    }
    
    let lastChecked = null;
    const checkboxes = document.querySelectorAll('input[name="domains"]');
    checkboxes.forEach(chk => {
        chk.addEventListener('click', function(e) {
            if (!lastChecked) {
                lastChecked = this;
                return;
            }
            if (e.shiftKey) {
                const start = Array.from(checkboxes).indexOf(this);
                const end = Array.from(checkboxes).indexOf(lastChecked);
                const min = Math.min(start, end);
                const max = Math.max(start, end);
                for (let i = min; i <= max; i++) {
                    checkboxes[i].checked = lastChecked.checked;
                }
            }
            lastChecked = this;
        });
    });

    let allSelected = false;
    function selectAll() {
        allSelected = !allSelected;
        checkboxes.forEach(cb => cb.checked = allSelected);
    }
      function formatTimes() {
        document.querySelectorAll('.local-time').forEach(el => {
          const dt = el.getAttribute('data-time');
          if (dt) {
            el.textContent = new Date(dt).toLocaleString();
          }
        });
      }
      formatTimes();
    </script>
</body>
</html>`;
}


// ── AI Classification & Policy Engine ──────────────────────────────────────



const DEFAULT_CATEGORY_POLICY = {
    "GAMBLING": "BLOCK",
    "ADULT_SEXUAL": "BLOCK",
    "DRUGS": "BLOCK",
    "WEAPONS": "BLOCK",
    "GRAPHIC_VIOLENCE": "BLOCK",
    "HATE_EXTREMISM": "BLOCK",
    "MALWARE_PHISHING": "BLOCK",
    "SCAM_FRAUD": "BLOCK",
    "PROXY_VPN_BYPASS": "BLOCK"
};

async function getCategoryPolicy(env) {
    try {
        const raw = await env.SAFEBROWSER_KV.get('category_policy');
        if (raw) return JSON.parse(raw);
    } catch (e) { }
    return DEFAULT_CATEGORY_POLICY;
}

// Scans pending domains and groups by hostname to find best context
function getBestContexts(pendingArray) {
    const map = new Map();
    for (const item of pendingArray) {
        if (!item || !item.domain) continue;
        if (item.lastResult === "LOW_CONFIDENCE") continue; // Never retry low confidence via AI

        const dom = String(item.domain).toLowerCase().trim().replace(/^www\./, '');
        const title = String(item.title || '');
        const desc = String(item.description || '');
        const url = String(item.url || '');

        let score = 0;
        if (title.length > 3 && title.toLowerCase() !== 'home') score += 2;
        if (desc.length > 5) score += 3;
        if (url.length > dom.length + 8) score += 1;

        const current = map.get(dom);
        if (!current || score > current.score) {
            map.set(dom, { domain: dom, title, description: desc, url, score, attempts: item.attempts || 0 });
        }
    }

    const results = Array.from(map.values());
    // Sort by attempts ascending (0 attempts first), then by score descending
    results.sort((a, b) => {
        if (a.attempts !== b.attempts) return a.attempts - b.attempts;
        return b.score - a.score;
    });
    return results;
}

async function callAI(env, domainsBatch, aiCategories = []) {
    const apiKey = env.AI_API_KEY;
    if (!apiKey) throw new Error("AI_API_KEY not set");
    const model = env.AI_MODEL || "glm-5.3";
    const endpoint = "https://agentrouter.org/v1/chat/completions";

    const prompt = `You are a strict internet safety classifier.

Your primary goal is to determine the primary category of each domain.

Use all information provided (domain name, URL, title, and description).

If you can confidently classify the domain from the provided information, do so.

If the provided information is insufficient and live web search is available, perform a web search before returning UNKNOWN or Low confidence.

Important:
Any website that contains anime or comics or cartoons related content even turning image into anime style images should be categorized to comics

Priority Rules

Always classify by the PRIMARY SERVICE offered.

Never classify infrastructure or software services as ENTERTAINMENT simply because users can access entertainment through them.

Examples:
- BrowserCat → VIRTUAL_BROWSER
- Browserling → VIRTUAL_BROWSER
- BrowserStack Live → VIRTUAL_BROWSER
- Steel Browser → VIRTUAL_BROWSER
- Kasm Browser → VIRTUAL_BROWSER
- YouTube → VIDEO_STREAMING
- Netflix → VIDEO_STREAMING
- Crunchyroll → VIDEO_STREAMING
- MangaDex → COMICS

When multiple categories appear applicable, always choose the MOST SPECIFIC category rather than a broader one.

Do not invent information.
If live search is unavailable or you still cannot determine the category with high confidence, return category "UNKNOWN" with an appropriate confidence score.
We use only confidence which is more than 0.89
Confidence Guidelines:
- 0.95–1.00: Very certain
- 0.90–0.94:  Very Likely correct
-0.89-0.85: Likely correct
- Below 0.80: Use UNKNOWN unless strong evidence exists.
You MUST choose exactly ONE category from this list:
${aiCategories.join(", ")}

Return ONLY a JSON array of objects with keys: "domain", "category", "confidence" (0.0 to 1.0), and "reason".
Do not include markdown blocks or any other text.

Domains to classify:
${JSON.stringify(domainsBatch.map(d => ({ domain: d.domain, title: d.title, description: d.description })), null, 2)}`;

    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${apiKey}`,
            "User-Agent": "claude-cli/2.1.119 (external, cli)",
            "x-app": "cli",
            "X-Stainless-Lang": "js",
            "X-Stainless-Arch": "x64",
            "X-Stainless-OS": "Linux",
            "anthropic-version": "2023-06-01",
            "anthropic-beta": "interleaved-thinking-2025-05-14,redact-thinking-2026-02-12,context-management-2025-06-27,prompt-caching-scope-2026-01-05,claude-code-20250219",
            "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
            model: model,
            messages: [{ role: "user", content: prompt }],
            temperature: 0.0
        })
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`AI API HTTP error: ${response.status} - ${errText}`);
    }

    const data = await response.json();
    let content = "";
    if (data.choices && data.choices.length > 0 && data.choices[0].message && data.choices[0].message.content) {
        content = data.choices[0].message.content.trim();
    } else {
        throw new Error("Unexpected API response structure: " + JSON.stringify(data));
    }

    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
        content = jsonMatch[1];
    } else {
        const startIdx = content.indexOf('[');
        const endIdx = content.lastIndexOf(']');
        if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
            content = content.substring(startIdx, endIdx + 1);
        }
    }

    try {
        return JSON.parse(content);
    } catch (err) {
        console.error("AI JSON Parse Error. Raw content:", content);
        throw new Error("AI returned invalid JSON. Raw: " + String(content).substring(0, 200));
    }
}

// Background classification immediately after POST /api/domains
async function classifyBackground(env, newEntries) {
    try {
        if (!env.AI_API_KEY) return;

        const aiCategoriesRaw = await env.SAFEBROWSER_KV.get('ai_categories') || '[]';
        let aiCategories = JSON.parse(aiCategoriesRaw);
        if (aiCategories.length === 0) aiCategories = ["OTHER"];

        const pendingRaw = await env.SAFEBROWSER_KV.get('pending_domains') || '[]';
        const pending = JSON.parse(pendingRaw);

        const classRaw = await env.SAFEBROWSER_KV.get('domain_classifications') || '{}';
        const classifications = JSON.parse(classRaw);
        const manualBlocksRaw = await env.SAFEBROWSER_KV.get('manual_blocks') || '[]';
        const manualBlocks = new Set(JSON.parse(manualBlocksRaw));
        const manualAllowsRaw = await env.SAFEBROWSER_KV.get('manual_allows') || '[]';
        const manualAllows = new Set(JSON.parse(manualAllowsRaw));

        const newHostnames = [...new Set(newEntries.map(e => e.domain))];
        const relevantPending = pending.filter(p => {
            if (!newHostnames.includes(p.domain)) return false;
            if (classifications[p.domain]) return false;
            if (manualBlocks.has(p.domain)) return false;
            if (manualAllows.has(p.domain)) return false;
            return true;
        });

        const bestContexts = getBestContexts(relevantPending);
        if (bestContexts.length === 0) return;

        // Take up to 5 for immediate processing
        const batch = bestContexts.slice(0, 10);

        const aiResults = await callAI(env, batch, aiCategories);
        const stats = await processAiResults(env, aiResults, batch, aiCategories);
        await logAiRun(env, 'Background Trigger', batch.length, stats.success, stats.low, null, stats.results);
    } catch (e) {
        console.error("classifyBackground error:", e);
        await logAiRun(env, 'Background Trigger', 0, 0, 0, String(e.message));
    }
}

// Scheduled retry mechanism
async function runScheduler(env, ctx) {
    if (!env.AI_API_KEY) return;

    try {
        const aiCategoriesRaw = await env.SAFEBROWSER_KV.get('ai_categories') || '[]';
        let aiCategories = JSON.parse(aiCategoriesRaw);
        if (aiCategories.length === 0) aiCategories = ["OTHER"];

        const pendingRaw = await env.SAFEBROWSER_KV.get('pending_domains') || '[]';
        let pending = JSON.parse(pendingRaw);

        const classRaw = await env.SAFEBROWSER_KV.get('domain_classifications') || '{}';
        const classifications = JSON.parse(classRaw);
        const manualBlocksRaw = await env.SAFEBROWSER_KV.get('manual_blocks') || '[]';
        const manualBlocks = new Set(JSON.parse(manualBlocksRaw));
        const manualAllowsRaw = await env.SAFEBROWSER_KV.get('manual_allows') || '[]';
        const manualAllows = new Set(JSON.parse(manualAllowsRaw));

        pending = pending.filter(p => {
            if (classifications[p.domain]) return false; // already classified
            if (manualBlocks.has(p.domain)) return false; // already manually blocked
            if (manualAllows.has(p.domain)) return false; // already manually allowed
            return true;
        });

        const bestContexts = getBestContexts(pending);

        const MAX_CHUNKS = 1;
        const BATCH_SIZE = 10;

        for (let i = 0; i < Math.min(bestContexts.length, MAX_CHUNKS * BATCH_SIZE); i += BATCH_SIZE) {
            const batch = bestContexts.slice(i, i + BATCH_SIZE);
            try {
                const aiResults = await callAI(env, batch, aiCategories);
                const stats = await processAiResults(env, aiResults, batch, aiCategories);
                await logAiRun(env, 'Scheduler / Manual', batch.length, stats.success, stats.low, null, stats.results);
            } catch (e) {
                console.error("Scheduler API failure, stopping cron cycle:", e);
                await logAiRun(env, 'Scheduler / Manual', batch.length, 0, 0, String(e.message));
                // Increment attempts for this batch
                const pRaw = await env.SAFEBROWSER_KV.get('pending_domains') || '[]';
                let pList = JSON.parse(pRaw);
                batch.forEach(b => {
                    pList.forEach(p => {
                        if (p.domain === b.domain) p.attempts = (p.attempts || 0) + 1;
                    });
                });
                await env.SAFEBROWSER_KV.put('pending_domains', JSON.stringify(pList));
                break; // fail fast
            }
        }
    } catch (e) {
        console.error("Scheduler error:", e);
    }
}

async function processAiResults(env, aiResults, batch, aiCategories = []) {
    let stats = { success: 0, low: 0, results: Array.isArray(aiResults) ? aiResults : [] };
    if (!Array.isArray(aiResults)) return stats;

    const classRaw = await env.SAFEBROWSER_KV.get('domain_classifications') || '{}';
    const classifications = JSON.parse(classRaw);

    let updatedClassifications = false;
    let successfulDomains = new Set();
    let lowConfidenceDomains = new Set();

    for (const res of aiResults) {
        if (!res.domain || !res.category) continue;
        const dom = res.domain.toLowerCase();

        // Concurrency check
        if (classifications[dom]) {
            successfulDomains.add(dom);
            continue;
        }

        if (res.confidence >= 0.85) {
            classifications[dom] = {
                category: aiCategories.includes(res.category) ? res.category : "OTHER",
                confidence: res.confidence,
                reason: res.reason,
                timestamp: Date.now()
            };
            updatedClassifications = true;
            successfulDomains.add(dom);
            stats.success++;
        } else {
            lowConfidenceDomains.add(dom);
            stats.low++;
        }
    }

    if (updatedClassifications) {
        await env.SAFEBROWSER_KV.put('domain_classifications', JSON.stringify(classifications));
        await rebuildEffectiveConfig(env);
    }

    // Update pending_domains safely
    const pRaw = await env.SAFEBROWSER_KV.get('pending_domains') || '[]';
    let pList = JSON.parse(pRaw);

    pList = pList.filter(p => {
        const dom = String(p.domain).toLowerCase();
        if (successfulDomains.has(dom)) return false; // remove successful
        if (lowConfidenceDomains.has(dom)) {
            p.lastResult = "LOW_CONFIDENCE";
            p.lastAttemptAt = Date.now();
        }
        return true;
    });

    await env.SAFEBROWSER_KV.put('pending_domains', JSON.stringify(pList));
    return stats;
}

async function rebuildEffectiveConfig(env) {
    const configRaw = await env.SAFEBROWSER_KV.get('config');
    let config = configRaw ? JSON.parse(configRaw) : {
        version: '1.0.0', updated: new Date().toISOString(),
        blocked_domains: [], blocked_keywords: [], video_blocking: true, audio_blocking: true
    };

    const policy = await getCategoryPolicy(env);
    const classRaw = await env.SAFEBROWSER_KV.get('domain_classifications') || '{}';
    const classifications = JSON.parse(classRaw);

    const manualBlocksRaw = await env.SAFEBROWSER_KV.get('manual_blocks') || '[]';
    const manualBlocks = JSON.parse(manualBlocksRaw);

    let effective = new Set(manualBlocks);

    for (const [dom, data] of Object.entries(classifications)) {
        if (policy[data.category] === "BLOCK") {
            effective.add(dom);
        }
    }

    const manualAllowsRaw = await env.SAFEBROWSER_KV.get('manual_allows') || '[]';
    const manualAllows = JSON.parse(manualAllowsRaw);
    for (const allow of manualAllows) {
        effective.delete(allow);
    }

    config.blocked_domains = Array.from(effective);

    const parts = (config.version || '1.0.0').split('.');
    parts[2] = (parseInt(parts[2] || '0') + 1).toString();
    config.version = parts.join('.');
    config.updated = new Date().toISOString();

    await env.SAFEBROWSER_KV.put('config', JSON.stringify(config));
}

async function logAiRun(env, trigger, domainsCount, successCount, lowConfCount, errorStr = null, results = []) {
    try {
        const logsRaw = await env.SAFEBROWSER_KV.get('ai_logs') || '[]';
        let logs = JSON.parse(logsRaw);
        if (!Array.isArray(logs)) logs = [];

        logs.unshift({
            timestamp: new Date().toISOString(),
            trigger,
            domainsCount,
            successCount,
            lowConfCount,
            error: errorStr,
            results
        });

        if (logs.length > 50) logs = logs.slice(0, 50);
        await env.SAFEBROWSER_KV.put('ai_logs', JSON.stringify(logs));
    } catch (e) {
        console.error("Failed to write AI log:", e);
    }
}
