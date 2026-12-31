package com.payplan.usage;

import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/* Turns Android's usage events into milliseconds per app per day. No Android imports, so it can be tested on a computer. */
public class UsageCalculator {
    // Values of android.app.usage.UsageEvents.Event
    public static final int RESUMED = 1, PAUSED = 2, SCREEN_OFF = 16, STOPPED = 23, SHUTDOWN = 26;

    public final Map<String, TreeMap<String, Long>> days = new HashMap<String, TreeMap<String, Long>>();
    private final Map<String, Set<String>> open = new HashMap<String, Set<String>>();
    private final Map<String, Long> since = new HashMap<String, Long>();

    public static String day(long time) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(time);
        int m = c.get(Calendar.MONTH) + 1, d = c.get(Calendar.DAY_OF_MONTH);
        return c.get(Calendar.YEAR) + (m < 10 ? "-0" : "-") + m + (d < 10 ? "-0" : "-") + d;
    }

    private static long nextMidnight(long time) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(time);
        c.set(Calendar.HOUR_OF_DAY, 0);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        c.add(Calendar.DAY_OF_MONTH, 1);
        return c.getTimeInMillis();
    }

    private void count(String app, long from, long to) {
        TreeMap<String, Long> byDay = days.get(app);
        if (byDay == null) days.put(app, byDay = new TreeMap<String, Long>());
        while (from < to) {
            long end = Math.min(to, nextMidnight(from));
            String key = day(from);
            Long old = byDay.get(key);
            byDay.put(key, (old == null ? 0 : old) + (end - from));
            from = end;
        }
    }

    public void event(long time, String app, String screen, int type) {
        if (type == SCREEN_OFF || type == SHUTDOWN) {
            finish(time);
        } else if (type == RESUMED) {
            Set<String> screens = open.get(app);
            if (screens == null) open.put(app, screens = new HashSet<String>());
            if (screens.isEmpty()) since.put(app, time);
            screens.add(screen);
        } else if (type == PAUSED || type == STOPPED) {
            Set<String> screens = open.get(app);
            if (screens != null && screens.remove(screen) && screens.isEmpty()) count(app, since.get(app), time);
        }
    }

    /* Close everything that is still on screen. */
    public void finish(long time) {
        for (Map.Entry<String, Set<String>> e : open.entrySet()) {
            if (!e.getValue().isEmpty()) count(e.getKey(), since.get(e.getKey()), time);
        }
        open.clear();
    }

    public long minutes(String app, String day) {
        TreeMap<String, Long> byDay = days.get(app);
        Long ms = byDay == null ? null : byDay.get(day);
        return ms == null ? 0 : Math.min(1440, Math.round(ms / 60000.0));
    }
}
