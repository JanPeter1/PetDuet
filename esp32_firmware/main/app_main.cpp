#include "cyd_display.h"
#include "cyd_hw.h"
#include "cyd_touch.h"
#include "cyd_storage.h"
#include "cyd_net.h"
#include "cyd_lvgl_ui.h"
#include "../config.h"

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include <stdio.h>
#include <string.h>

static const char* TAG = "PETDUET_MAIN";

static CydDisplay s_display;
static AppRuntimeState s_app = {};

static void sync_calendar_and_streak(bool notifyUser) {
  int isoWeek = 0;
  uint32_t yyyymmdd = 0;
  int hour = 0;
  if (!cyd_net_get_berlin_time(&isoWeek, &yyyymmdd, &hour)) {
    return;
  }
  bool changed = false;
  if (isoWeek > 0 && s_app.engine.updateSeasonByIsoWeek(isoWeek)) {
    changed = true;
    if (notifyUser) {
      cyd_lvgl_show_banner(LANG_DE ? "Neue Jahreszeit aktiv!" : "Season updated!", 2600);
    }
  }
  if (yyyymmdd >= 20000101U && s_app.engine.updateLoginDay(yyyymmdd)) {
    changed = true;
    if (notifyUser) {
      char msg[56];
      snprintf(msg, sizeof(msg),
               LANG_DE ? "Neuer Tag! Streak Tag %u!" : "New Day! Streak Day %u!",
               (unsigned)s_app.engine.consecutiveLoginDays);
      cyd_sound_level_up();
      cyd_lvgl_show_banner(msg, 3000);
    }
  }
  if (changed) {
    cyd_storage_save_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
    s_app.dirtyUi = true;
  }
}

static void on_ota_progress(const char* stage, int percent) {
  cyd_lvgl_show_ota_progress(stage, percent);
}

static void handle_net_packet(const NetPacket& pkt, const char* viaMode) {
  if (strlen(pkt.type) == 0) return;

  if (viaMode && strlen(viaMode) > 0) {
    if (strcmp(viaMode, "LAN") == 0 || strcmp(s_app.friendPet.linkMode, "LAN") != 0) {
      strncpy(s_app.friendPet.linkMode, viaMode, sizeof(s_app.friendPet.linkMode) - 1);
      s_app.friendPet.linkMode[sizeof(s_app.friendPet.linkMode) - 1] = '\0';
    }
  }

  if (strcmp(pkt.type, "TREAT") == 0) {
    cyd_sound_treat_received();
    s_app.engine.receiveRemoteTreat();
    cyd_lvgl_show_banner(LANG_DE ? "Freund hat Snack gesendet!" : "Friend sent a Treat!", 3000);
  } else if (strcmp(pkt.type, "CHAT") == 0) {
    cyd_sound_treat_received();
    if (strlen(pkt.text) > 0) {
      strncpy(s_app.friendPet.speechBalloon, pkt.text, sizeof(s_app.friendPet.speechBalloon) - 1);
      s_app.friendPet.speechBalloon[sizeof(s_app.friendPet.speechBalloon) - 1] = '\0';
      s_app.friendPet.balloonUntilMs = cyd_millis() + 6000;
    }
  } else if (strcmp(pkt.type, "MAGIC") == 0) {
    cyd_sound_treat_received();
    s_app.engine.stats.health = (uint8_t)engineMin(100, s_app.engine.stats.health + 30);
    s_app.engine.stats.happiness = (uint8_t)engineMin(100, s_app.engine.stats.happiness + 25);
    cyd_lvgl_show_banner(LANG_DE ? "Freund-Segen erhalten!" : "Friend Blessing received!", 3000);
  } else if (strcmp(pkt.type, "MAGIC_SYNC") == 0) {
    uint32_t now = cyd_millis();
    if (s_app.dualCastUntilMs > 0 && now <= s_app.dualCastUntilMs) {
      s_app.dualCastUntilMs = 0;
      s_app.friendDualCastUntilMs = 0;
      s_app.auroraUntilMs = now + 4000U;
      s_app.engine.stats.health = (uint8_t)engineMin(100, s_app.engine.stats.health + 50);
      s_app.engine.stats.happiness = (uint8_t)engineMin(100, s_app.engine.stats.happiness + 40);
      s_app.engine.addXP(100);
      s_app.engine.addKnownItemById("food_berry_pie", 1);
      cyd_set_rgb(false, true, true); // Cyan Aurora flash
      cyd_sound_level_up();
      cyd_lvgl_show_banner(LANG_DE ? "ASTRALE HARMONIE! +100XP +Tarte!" : "ASTRAL HARMONY! +100XP +Tart!", 3500);
    } else {
      s_app.friendDualCastUntilMs = now + 10000U;
      cyd_sound_treat_received();
      cyd_lvgl_show_banner(LANG_DE ? "Freund ruft Harmonie! Jetzt MGC+!" : "Friend calls Harmony! Press MGC+!", 3500);
    }
  } else if (strcmp(pkt.type, "QUEST") == 0) {
    cyd_sound_treat_received();
    s_app.engine.coins += 20;
    s_app.engine.addXP(25);
    cyd_lvgl_show_banner(LANG_DE ? "Koop-Quest vom Freund! +20$" : "Co-op Quest from Friend! +20$", 3000);
  } else if (strcmp(pkt.type, "COOP_QUEST_START") == 0) {
    // text = "questId|remainingSec"
    char qid[24] = "";
    unsigned rem = 0;
    const char* bar = strchr(pkt.text, '|');
    if (bar) {
      size_t n = (size_t)(bar - pkt.text);
      if (n >= sizeof(qid)) n = sizeof(qid) - 1;
      memcpy(qid, pkt.text, n);
      qid[n] = '\0';
      rem = (unsigned)atoi(bar + 1);
    }
    if (s_app.engine.receiveCoopQuestStart(qid, (uint16_t)rem)) {
      cyd_sound_treat_received();
      cyd_lvgl_show_banner(LANG_DE ? "Koop-Quest gestartet! Siehe QUEST" : "Co-op quest started! See QUEST", 3500);
    }
  } else if (strcmp(pkt.type, "COOP_QUEST_PROGRESS") == 0) {
    // text = "questId|action"
    char qid[24] = "";
    const char* bar = strchr(pkt.text, '|');
    if (bar) {
      size_t n = (size_t)(bar - pkt.text);
      if (n >= sizeof(qid)) n = sizeof(qid) - 1;
      memcpy(qid, pkt.text, n);
      qid[n] = '\0';
      s_app.engine.receiveCoopProgress(qid, bar + 1); // completion toast comes from the main loop
    }
  } else if (strcmp(pkt.type, "EVENT_COOP") == 0) {
    if (s_app.engine.receiveCoopEvent(pkt.text)) {
      cyd_lvgl_announce_pending_event();
    }
  } else if (strcmp(pkt.type, "TRADE") == 0) {
    cyd_sound_treat_received();
    cyd_lvgl_show_banner(LANG_DE ? "Tausch-Angebot erhalten!" : "Trade offer received!", 3000);
  } else if (strcmp(pkt.type, "TRADE_OFFER") == 0) {
    s_app.incomingTrade.active = true;
    const char* fromSrc = strlen(pkt.from) > 0 ? pkt.from : s_app.friendPet.deviceId;
    strncpy(s_app.incomingTrade.fromDevice, fromSrc, sizeof(s_app.incomingTrade.fromDevice) - 1);
    s_app.incomingTrade.fromDevice[sizeof(s_app.incomingTrade.fromDevice) - 1] = '\0';
    strncpy(s_app.incomingTrade.tradeId, pkt.tradeId, sizeof(s_app.incomingTrade.tradeId) - 1);
    s_app.incomingTrade.tradeId[sizeof(s_app.incomingTrade.tradeId) - 1] = '\0';
    strncpy(s_app.incomingTrade.offeredId, pkt.offeredId, sizeof(s_app.incomingTrade.offeredId) - 1);
    s_app.incomingTrade.offeredId[sizeof(s_app.incomingTrade.offeredId) - 1] = '\0';
    const char* offName = strlen(pkt.offeredName) > 0 ? pkt.offeredName : pkt.offeredId;
    strncpy(s_app.incomingTrade.offeredName, offName, sizeof(s_app.incomingTrade.offeredName) - 1);
    s_app.incomingTrade.offeredName[sizeof(s_app.incomingTrade.offeredName) - 1] = '\0';
    strncpy(s_app.incomingTrade.requestedId, pkt.requestedId, sizeof(s_app.incomingTrade.requestedId) - 1);
    s_app.incomingTrade.requestedId[sizeof(s_app.incomingTrade.requestedId) - 1] = '\0';
    const char* reqName = strlen(pkt.requestedName) > 0 ? pkt.requestedName : (LANG_DE ? "Geschenk" : "Gift");
    strncpy(s_app.incomingTrade.requestedName, reqName, sizeof(s_app.incomingTrade.requestedName) - 1);
    s_app.incomingTrade.requestedName[sizeof(s_app.incomingTrade.requestedName) - 1] = '\0';
    cyd_sound_treat_received();
    cyd_lvgl_show_banner(LANG_DE ? "Tausch-Angebot! TAUSCH druecken!" : "Trade offer! Press TRADE!", 3500);
    if (s_app.activeModal == TAB_TRADE) {
      cyd_lvgl_open_modal(TAB_TRADE);
    }
  } else if (strcmp(pkt.type, "TRADE_ACCEPT") == 0) {
    if (s_app.outgoingTrade.active &&
        (strlen(pkt.tradeId) == 0 || strcmp(pkt.tradeId, s_app.outgoingTrade.tradeId) == 0)) {
      const char* recvId = strlen(pkt.requestedId) > 0 ? pkt.requestedId : s_app.outgoingTrade.requestedId;
      if (recvId && strlen(recvId) > 0) {
        s_app.engine.addKnownItemById(recvId, 1);
      }
      s_app.engine.addXP(35);
      memset(&s_app.outgoingTrade, 0, sizeof(s_app.outgoingTrade));
      cyd_sound_level_up();
      cyd_lvgl_show_banner(LANG_DE ? "Tausch erfolgreich! +35XP" : "Trade complete! +35XP", 3200);
      if (s_app.activeModal == TAB_TRADE) {
        cyd_lvgl_open_modal(TAB_TRADE);
      }
    }
  } else if (strcmp(pkt.type, "TRADE_DECLINE") == 0) {
    if (s_app.outgoingTrade.active &&
        (strlen(pkt.tradeId) == 0 || strcmp(pkt.tradeId, s_app.outgoingTrade.tradeId) == 0)) {
      s_app.engine.addKnownItemById(s_app.outgoingTrade.offeredId, 1);
      memset(&s_app.outgoingTrade, 0, sizeof(s_app.outgoingTrade));
      cyd_sound_warning();
      cyd_lvgl_show_banner(LANG_DE ? "Tausch abgelehnt (zurueck)" : "Trade declined (returned)", 3000);
      if (s_app.activeModal == TAB_TRADE) {
        cyd_lvgl_open_modal(TAB_TRADE);
      }
    } else if (s_app.incomingTrade.active &&
               (strlen(pkt.tradeId) == 0 || strcmp(pkt.tradeId, s_app.incomingTrade.tradeId) == 0)) {
      memset(&s_app.incomingTrade, 0, sizeof(s_app.incomingTrade));
      cyd_lvgl_show_banner(LANG_DE ? "Tausch abgebrochen." : "Trade cancelled.", 2500);
      if (s_app.activeModal == TAB_TRADE) {
        cyd_lvgl_open_modal(TAB_TRADE);
      }
    }
  }
  s_app.dirtyUi = true;
}

static void on_lan_packet(const NetPacket& pkt) {
  handle_net_packet(pkt, "LAN");
}

// Network calls (TLS handshake + HTTP) run in the UI loop and block it for 1-5 s, during which
// touches are lost or delayed. Postpone periodic requests while the player is using the screen
// (touch within the last 4 s); after 3x the normal interval they run anyway.
static bool net_may_block_ui(uint32_t sinceLastMs, uint32_t intervalMs) {
  if (sinceLastMs >= intervalMs * 3U) return true;
  return lv_disp_get_inactive_time(NULL) >= 4000U;
}

static void on_relay_packet(const NetPacket& pkt) {
  handle_net_packet(pkt, "NET");
}

static void enter_ap_portal_loop(void) {
  cyd_set_rgb(false, false, true);
  cyd_net_start_ap_portal(s_app.config);
  cyd_lvgl_show_ap_screen();
  s_app.apCancelRequested = false;

  while (!s_app.apCancelRequested) {
    lv_timer_handler();
    cyd_delay_ms(15);
  }

  cyd_net_stop_all();
  s_app.offlineMode = true;
  strcpy(s_app.friendPet.linkMode, "OFF");
  cyd_set_rgb(true, false, false);
  cyd_lvgl_show_main_screen();
  cyd_lvgl_show_banner(LANG_DE ? "Offline Modus aktiv" : "Offline Mode active", 2500);
}

extern "C" void app_main(void) {
  ESP_LOGI(TAG, "PetDuet CYD Booting (ESP-IDF + LVGL v8)...");

  // 1. Hardware init (LED, Buzzer, Backlight, SPI Display, SPI Touch, ADC LDR)
  cyd_hw_init();
  cyd_set_rgb(true, true, false); // Yellow boot indicator
  cyd_play_tone(880, 60);

  s_display.init();
  cyd_touch_init();
  cyd_lvgl_init(&s_display);

  // 2. Storage (NVS + SPIFFS) & Engine setup
  cyd_storage_init(s_app.config);
  TamagotchiCoreEngine::copyStr(s_app.engine.biome, sizeof(s_app.engine.biome), s_app.config.biome);
  TamagotchiCoreEngine::copyStr(s_app.engine.name, sizeof(s_app.engine.name), s_app.config.trainerName);

  TamagotchiCoreEngine::copyStr(s_app.friendPet.deviceId, sizeof(s_app.friendPet.deviceId), s_app.config.friendId);
  strcpy(s_app.friendPet.name, "Sunscale");
  strcpy(s_app.friendPet.biome, "desert");
  strcpy(s_app.friendPet.phase, "Baby");
  s_app.friendPet.level = 2;
  s_app.friendPet.health = 95;
  s_app.friendPet.hunger = 80;
  s_app.friendPet.port = SOCKET_PORT;
  strcpy(s_app.friendPet.linkMode, "OFF");
  strcpy(s_app.friendPet.speechBalloon, "Hello Buddy!");

  s_app.engine.descPreferDe = (LANG_DE != 0);
  cyd_storage_load_rules(s_app.engine);
  bool hasLocalSave = cyd_storage_has_pet_save();
  if (hasLocalSave) {
    cyd_storage_load_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
  }
  if (!hasLocalSave) {
    // Fresh device: run the setup wizard (name + biome) before the game starts
    s_app.engine.setupDone = false;
  }
  s_app.engine.syncXpNextWithRules();
  s_app.lastCloudSaveEpoch = cyd_storage_load_cloud_ts();
  s_app.ambientLdr = cyd_read_ldr();
  cyd_lvgl_set_app_state(&s_app);

  // Validate current A/B OTA partition after successful init
  cyd_net_mark_ota_valid(nullptr);

  // 3. BOOT button held -> force SoftAP WiFi config portal
  if (cyd_boot_button_pressed()) {
    ESP_LOGI(TAG, "BOOT button held -> launching AP config portal");
    enter_ap_portal_loop();
  } else {
    cyd_lvgl_show_boot_screen(s_app.config.wifiSsid);
    char ipBuf[20] = "";
    if (cyd_net_connect_sta(s_app.config, ipBuf, sizeof(ipBuf))) {
      cyd_net_init_sntp();
      cyd_net_start_p2p_server(SOCKET_PORT);
      cyd_set_rgb(false, true, false);
      cyd_sound_level_up();

      if (!cyd_net_test_php_server(s_app.config)) {
        cyd_set_rgb(true, false, true);
        cyd_lvgl_show_server_error_screen(ipBuf, s_app.config.serverUrl);
        s_app.apCancelRequested = false;
        s_app.retryPortalRequested = false;
        while (!s_app.apCancelRequested && !s_app.retryPortalRequested) {
          lv_timer_handler();
          cyd_delay_ms(15);
        }
        if (s_app.retryPortalRequested) {
          enter_ap_portal_loop();
        } else {
          s_app.offlineMode = true;
          strcpy(s_app.friendPet.linkMode, "OFF");
          cyd_set_rgb(true, false, false);
          cyd_lvgl_show_main_screen();
        }
      } else {
        cyd_net_mark_ota_valid(&s_app.config);
        bool autoRestored = false;
        if (!hasLocalSave) {
          char restoredTrainer[24] = "";
          uint32_t cldTs = 0;
          if (cyd_net_cloud_load(
                s_app.config, s_app.engine,
                s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent,
                restoredTrainer, sizeof(restoredTrainer), &cldTs)) {
            if (strlen(restoredTrainer) > 0) {
              strncpy(s_app.config.trainerName, restoredTrainer, sizeof(s_app.config.trainerName) - 1);
              s_app.config.trainerName[sizeof(s_app.config.trainerName) - 1] = '\0';
            }
            strncpy(s_app.config.biome, s_app.engine.biome, sizeof(s_app.config.biome) - 1);
            s_app.config.biome[sizeof(s_app.config.biome) - 1] = '\0';
            cyd_storage_save_config(s_app.config);
            cyd_storage_save_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
            if (cldTs > 0) {
              s_app.lastCloudSaveEpoch = cldTs;
              cyd_storage_save_cloud_ts(cldTs);
            }
            s_app.cloudSyncOk = true;
            s_app.lastCloudSaveMs = cyd_millis();
            autoRestored = true;
            ESP_LOGI(TAG, "Fresh flash detected -> auto-restored cloud backup for %s", s_app.config.deviceId);
          }
        }
        cyd_net_sync_php_server(s_app.config, s_app.engine, s_app.friendPet);
        sync_calendar_and_streak(false);
        char otaMsg[48] = "";
        cyd_net_check_ota(s_app.config, s_app.engine, on_ota_progress, otaMsg, sizeof(otaMsg));
        cyd_lvgl_show_main_screen();
        if (autoRestored) {
          cyd_sound_level_up();
          cyd_lvgl_show_banner(LANG_DE ? "Cloud-Stand wiederhergestellt!" : "Cloud backup restored!", 3200);
        } else {
          cyd_lvgl_show_banner(LANG_DE ? "WLAN & Socket bereit!" : "WiFi & Socket ready!", 2500);
        }
      }
    } else {
      ESP_LOGW(TAG, "WiFi connect failed -> launching AP config portal");
      enter_ap_portal_loop();
    }
  }

  // 4. Main Real-Time Loop
  uint32_t lastTickMs       = cyd_millis();
  uint32_t lastRelayMs      = cyd_millis();
  uint32_t lastSyncMs       = cyd_millis();
  uint32_t lastOtaMs        = cyd_millis();
  uint32_t lastSaveMs       = cyd_millis();
  uint32_t lastJobUiMs      = cyd_millis();
  uint32_t lastClockMs      = cyd_millis();
  uint32_t lastLdrMs        = cyd_millis();
  uint32_t lastAlertSoundMs = 0;
  bool     wasAlertActive   = false;

  while (true) {
    uint32_t now = cyd_millis();

    // Incoming LAN socket messages + PHP relay polling (3s)
    if (!s_app.offlineMode) {
      cyd_net_poll_p2p_socket(on_lan_packet);
      if ((now - lastRelayMs) >= 3000U) {
        lastRelayMs = now;
        cyd_net_poll_relay(s_app.config, on_relay_packet);
      }
    }

    // Active job countdown & completion
    if (s_app.activeJob.running) {
      if ((now - s_app.activeJob.startedMs) >= s_app.activeJob.durationMs) {
        s_app.activeJob.running = false;
        uint8_t jIdx = s_app.activeJob.jobIndex;
        uint16_t cGain = 20;
        uint16_t xGain = 25;
        if (jIdx < s_app.engine.rules.jobCount) {
          const EngineJob& job = s_app.engine.rules.jobs[jIdx];
          cGain = job.coinReward;
          xGain = job.xpReward;
          if (strlen(job.matRewardId) > 0 && job.matRewardQty > 0) {
            s_app.engine.addKnownItemById(job.matRewardId, job.matRewardQty);
          }
          if (strlen(job.matReward2Id) > 0 && job.matReward2Qty > 0) {
            s_app.engine.addKnownItemById(job.matReward2Id, job.matReward2Qty);
          }
          if (strlen(job.foodRewardId) > 0 && job.foodRewardQty > 0) {
            s_app.engine.addKnownItemById(job.foodRewardId, job.foodRewardQty);
          }
        }
        uint8_t coinBonusPct = s_app.engine.getJobCoinBonusPct();
        if (coinBonusPct > 0) {
          cGain = (uint16_t)(((uint32_t)cGain * (100U + coinBonusPct) + 50U) / 100U);
        }
        s_app.engine.coins += cGain;
        s_app.engine.addXP(xGain);
        s_app.jobsCompleted++;
        cyd_sound_level_up();
        char bMsg[48];
        snprintf(bMsg, sizeof(bMsg),
                 LANG_DE ? "Beruf fertig! +%u$ +%uXP" : "Job complete! +%u$ +%uXP",
                 (unsigned)cGain, (unsigned)xGain);
        cyd_lvgl_show_banner(bMsg, 3200);
        if (s_app.activeModal == TAB_JOBS) {
          cyd_lvgl_open_modal(TAB_JOBS);
        }
        s_app.dirtyUi = true;
      } else if ((now - lastJobUiMs) >= 1000) {
        lastJobUiMs = now;
        if (s_app.activeModal == TAB_JOBS || s_app.activeModal == TAB_STATUS) {
          cyd_lvgl_open_modal(s_app.activeModal);
        }
        s_app.dirtyUi = true;
      }
    }

    // Core 6-second stat tick (Decoupled C++ Engine, pass elapsed seconds for poop & care-mistake timers)
    if ((now - lastTickMs) >= PET_TICK_INTERVAL_MS) {
      lastTickMs = now;
      s_app.engine.partnerLevel = (strcmp(s_app.friendPet.linkMode, "OFF") != 0) ? s_app.friendPet.level : 0;
      s_app.engine.tick((uint16_t)(PET_TICK_INTERVAL_MS / 1000U));
      s_app.dirtyUi = true;
    }

    // Engine -> network outbox (co-op quest + co-op event messages) and event toasts
    {
      EngineOutMsg om;
      while (s_app.engine.popOutbox(om)) {
        const char* t = (om.kind == OUT_QUEST_START) ? "COOP_QUEST_START"
                      : (om.kind == OUT_QUEST_PROGRESS) ? "COOP_QUEST_PROGRESS"
                      : (om.kind == OUT_EVENT_COOP) ? "EVENT_COOP" : nullptr;
        if (t) cyd_net_send_packet(s_app.config, s_app.friendPet, t, om.arg);
      }
      if (s_app.engine.pendingEventIdx >= 0) cyd_lvgl_announce_pending_event();
      if (s_app.engine.quest.status == 2 && !s_app.questDoneAnnounced) {
        s_app.questDoneAnnounced = true;
        cyd_sound_level_up();
        cyd_lvgl_show_banner(LANG_DE ? "Koop-Quest geschafft! Belohnung!" : "Co-op quest done! Reward!", 3500);
      } else if (s_app.engine.quest.status == 3 && !s_app.questDoneAnnounced) {
        s_app.questDoneAnnounced = true;
        cyd_lvgl_show_banner(LANG_DE ? "Koop-Quest abgelaufen" : "Co-op quest expired", 3000);
      } else if (s_app.engine.quest.status == 1) {
        s_app.questDoneAnnounced = false;
      }
    }

    // Periodic SNTP calendar week (Season) & midnight Login Streak check (30s)
    if (!s_app.offlineMode && (now - lastClockMs) >= 30000U) {
      lastClockMs = now;
      sync_calendar_and_streak(true);
    }

    // Periodic LDR ambient light sampling (5s)
    if ((now - lastLdrMs) >= 5000U) {
      lastLdrMs = now;
      uint16_t newLdr = cyd_read_ldr();
      int diffLdr = (int)newLdr - (int)s_app.ambientLdr;
      if (diffLdr < 0) diffLdr = -diffLdr;
      s_app.ambientLdr = newLdr;
      if (s_app.activeModal == TAB_STATUS && diffLdr > 150) {
        cyd_lvgl_open_modal(TAB_STATUS);
      }
    }

    // Manual OTA check triggered via UI dot
    if (s_app.triggerOtaRequested) {
      s_app.triggerOtaRequested = false;
      char otaMsg[48] = "";
      cyd_net_check_ota(s_app.config, s_app.engine, on_ota_progress, otaMsg, sizeof(otaMsg));
      if (strlen(otaMsg) > 0) cyd_lvgl_show_banner(otaMsg, 3000);
      s_app.dirtyUi = true;
    }

    // Manual NVS + Cloud Save triggered via Status tab
    if (s_app.triggerSaveRequested) {
      s_app.triggerSaveRequested = false;
      cyd_storage_save_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
      if (!s_app.offlineMode && cyd_net_is_wifi_connected()) {
        uint32_t cldTs = 0;
        bool ok = cyd_net_cloud_save(
          s_app.config, s_app.engine,
          s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent,
          &cldTs
        );
        s_app.cloudSyncOk = ok;
        if (ok) {
          s_app.lastCloudSaveMs = now;
          if (cldTs > 0) {
            s_app.lastCloudSaveEpoch = cldTs;
            cyd_storage_save_cloud_ts(cldTs);
          }
        }
        cyd_lvgl_show_banner(
          ok ? (LANG_DE ? "Lokal & Cloud gespeichert!" : "Saved Flash & Cloud!")
             : (LANG_DE ? "Lokal gespeichert (Cloud Err)" : "Saved Flash (Cloud Err)"),
          2500
        );
      } else {
        cyd_lvgl_show_banner(LANG_DE ? "Lokal im Flash gespeichert!" : "Saved to local Flash!", 2500);
      }
      s_app.dirtyUi = true;
    }

    // Manual Cloud Restore triggered via Status tab
    if (s_app.triggerCloudLoadRequested) {
      s_app.triggerCloudLoadRequested = false;
      char restoredTrainer[24] = "";
      uint32_t cldTs = 0;
      if (!s_app.offlineMode && cyd_net_is_wifi_connected() &&
          cyd_net_cloud_load(
            s_app.config, s_app.engine,
            s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent,
            restoredTrainer, sizeof(restoredTrainer), &cldTs)) {
        if (strlen(restoredTrainer) > 0) {
          strncpy(s_app.config.trainerName, restoredTrainer, sizeof(s_app.config.trainerName) - 1);
          s_app.config.trainerName[sizeof(s_app.config.trainerName) - 1] = '\0';
        }
        strncpy(s_app.config.biome, s_app.engine.biome, sizeof(s_app.config.biome) - 1);
        s_app.config.biome[sizeof(s_app.config.biome) - 1] = '\0';
        cyd_storage_save_config(s_app.config);
        cyd_storage_save_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
        if (cldTs > 0) {
          s_app.lastCloudSaveEpoch = cldTs;
          cyd_storage_save_cloud_ts(cldTs);
        }
        s_app.cloudSyncOk = true;
        s_app.lastCloudSaveMs = now;
        cyd_net_sync_php_server(s_app.config, s_app.engine, s_app.friendPet);
        cyd_sound_level_up();
        cyd_lvgl_show_banner(LANG_DE ? "Cloud-Stand geladen!" : "Cloud backup loaded!", 2800);
      } else {
        cyd_sound_warning();
        cyd_lvgl_show_banner(LANG_DE ? "Cloud-Stand nicht gefunden!" : "No cloud backup found!", 2500);
      }
      s_app.dirtyUi = true;
    }

    // Periodic PHP Server sync (10s)
    if (!s_app.offlineMode && (now - lastSyncMs) >= SERVER_SYNC_INTERVAL_MS &&
        net_may_block_ui(now - lastSyncMs, SERVER_SYNC_INTERVAL_MS)) {
      lastSyncMs = now;
      if (cyd_net_sync_php_server(s_app.config, s_app.engine, s_app.friendPet)) {
        s_app.dirtyUi = true;
      }
    }

    // Periodic OTA check (15 min)
    if (!s_app.offlineMode && (now - lastOtaMs) >= OTA_CHECK_INTERVAL_MS &&
        net_may_block_ui(now - lastOtaMs, OTA_CHECK_INTERVAL_MS)) {
      lastOtaMs = now;
      char otaMsg[48] = "";
      cyd_net_check_ota(s_app.config, s_app.engine, on_ota_progress, otaMsg, sizeof(otaMsg));
    }

    // Periodic NVS + Cloud autosave (2 min)
    if ((now - lastSaveMs) >= 120000U) {
      lastSaveMs = now;
      cyd_storage_save_pet(s_app.engine, s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent);
      if (!s_app.offlineMode && cyd_net_is_wifi_connected() &&
          (lv_disp_get_inactive_time(NULL) >= 4000U || (now - s_app.lastCloudSaveMs) >= 360000U)) {
        uint32_t cldTs = 0;
        if (cyd_net_cloud_save(
              s_app.config, s_app.engine,
              s_app.recipesCrafted, s_app.jobsCompleted, s_app.spellsCast, s_app.treatsSent,
              &cldTs)) {
          s_app.cloudSyncOk = true;
          s_app.lastCloudSaveMs = now;
          if (cldTs > 0) {
            s_app.lastCloudSaveEpoch = cldTs;
            cyd_storage_save_cloud_ts(cldTs);
          }
          if (s_app.activeModal == TAB_STATUS) {
            cyd_lvgl_open_modal(TAB_STATUS);
          }
        } else {
          s_app.cloudSyncOk = false;
        }
      }
    }

    // Speech balloon, banner & co-op aurora timeouts
    if (s_app.friendPet.balloonUntilMs > 0 && now >= s_app.friendPet.balloonUntilMs) {
      s_app.friendPet.balloonUntilMs = 0;
      s_app.friendPet.speechBalloon[0] = '\0';
      s_app.dirtyUi = true;
    }
    if (s_app.bannerUntilMs > 0 && now >= s_app.bannerUntilMs) {
      s_app.bannerUntilMs = 0;
      s_app.bannerMsg[0] = '\0';
      s_app.dirtyUi = true;
    }
    if (s_app.dualCastUntilMs > 0 && now > s_app.dualCastUntilMs) {
      s_app.dualCastUntilMs = 0;
      s_app.dirtyUi = true;
    }
    if (s_app.friendDualCastUntilMs > 0 && now > s_app.friendDualCastUntilMs) {
      s_app.friendDualCastUntilMs = 0;
      s_app.dirtyUi = true;
    }
    if (s_app.auroraUntilMs > 0) {
      if (now >= s_app.auroraUntilMs) {
        s_app.auroraUntilMs = 0;
        cyd_set_rgb(!s_app.offlineMode ? false : true, !s_app.offlineMode, false);
        s_app.dirtyUi = true;
      } else {
        // Shimmer LED cyan <-> gold while aurora active
        bool alt = ((now / 350U) % 2U) == 0;
        cyd_set_rgb(alt, true, !alt);
        s_app.dirtyUi = true;
      }
    } else if (s_app.engine.attentionNeeded && !s_app.engine.isSleeping) {
      // Attention Call: blink Red/Yellow LED + periodic piezo warning beep (max 1x per 60s)
      bool blinkYellow = ((now / 500U) % 2U) == 0;
      cyd_set_rgb(true, blinkYellow, false);
      if (!wasAlertActive || (now - lastAlertSoundMs) >= 60000U) {
        lastAlertSoundMs = now;
        cyd_sound_warning();
      }
      wasAlertActive = true;
    } else if (wasAlertActive) {
      wasAlertActive = false;
      cyd_set_rgb(s_app.offlineMode, !s_app.offlineMode, false);
    }

    if (s_app.dirtyUi) {
      s_app.dirtyUi = false;
      cyd_lvgl_refresh_main_screen();
    }

    lv_timer_handler();
    cyd_delay_ms(15);
  }
}
