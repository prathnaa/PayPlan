package com.payplan.usage;

import android.app.Activity;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Process;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class MainActivity extends Activity {
    private static final int SAVE = 1;
    private static final String SITE = "https://arsh-a-shaikh.github.io/";
    private final List<String[]> apps = new ArrayList<String[]>(); // {package, name}
    private final List<String> dates = new ArrayList<String>();
    private UsageCalculator usage;
    private Map<String, Long> past = new HashMap<String, Long>(); // package -> milliseconds
    private long pastFrom; // 0 = Android gave no past totals
    private SharedPreferences prefs;
    private Set<String> chosen;
    private LinearLayout page;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("choices", MODE_PRIVATE);
        chosen = new HashSet<String>(prefs.getStringSet("apps", new HashSet<String>()));
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        page.setPadding(pad, pad, pad, pad);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.BLACK);
        scroll.addView(page);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        show();
    }

    private boolean allowed() {
        AppOpsManager ops = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getPackageName()) == AppOpsManager.MODE_ALLOWED;
    }

    private void text(String words, int size, int color) {
        TextView view = new TextView(this);
        view.setText(words);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setPadding(0, 8, 0, 8);
        page.addView(view);
    }

    private void button(String words, View.OnClickListener action) {
        Button b = new Button(this);
        b.setText(words);
        b.setAllCaps(false);
        b.setOnClickListener(action);
        b.setTextColor(Color.WHITE);
        b.setBackground(box(Color.parseColor("#6366f1"), Color.parseColor("#6366f1")));
        page.addView(b, spaced());
    }

    /* The website's look: rounded dark cards and purple buttons. */
    private GradientDrawable box(int fill, int border) {
        float density = getResources().getDisplayMetrics().density;
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(10 * density);
        shape.setStroke((int) density, border);
        return shape;
    }

    private LinearLayout.LayoutParams spaced() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = (int) (10 * getResources().getDisplayMetrics().density);
        return params;
    }

    /* One line per ticked app and day, then one past total per app. */
    private String csv() {
        StringBuilder csv = new StringBuilder("date,app,minutes,from\n");
        String today = UsageCalculator.day(System.currentTimeMillis());
        for (String[] app : apps) {
            if (!chosen.contains(app[0])) continue;
            String name = "\"" + app[1].replace("\"", "\"\"") + "\"";
            for (String day : dates) {
                csv.append(day).append(',').append(name).append(',').append(usage.minutes(app[0], day)).append(",\n");
            }
            if (pastFrom > 0) {
                csv.append(today).append(',').append(name).append(',').append(pastMinutes(app[0])).append(',')
                        .append(UsageCalculator.day(pastFrom)).append('\n');
            }
        }
        return csv.toString();
    }

    /* Opens the website inside this app (a browser "custom tab"), with the usage after the #. */
    private void showResults() {
        read();
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(SITE + "#phone=" + Uri.encode(csv())));
        Bundle extras = new Bundle();
        extras.putBinder("android.support.customtabs.extra.SESSION", null);
        open.putExtras(extras);
        open.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", Color.BLACK);
        try {
            startActivity(open);
        } catch (Exception e) {
            Toast.makeText(this, "No web browser found on this phone", Toast.LENGTH_LONG).show();
        }
    }

    private final View.OnClickListener openSettings = new View.OnClickListener() {
        public void onClick(View v) {
            try {
                startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
            } catch (Exception e) {
                startActivity(new Intent(Settings.ACTION_SETTINGS));
            }
        }
    };

    private void show() {
        page.removeAllViews();
        text("PayPlan Usage", 24, Color.WHITE);
        if (!allowed()) {
            text("To measure how long you use your subscription apps, PayPlan Usage needs Usage Access.\n\n"
                    + "It reads only which app was on screen and when. It cannot see what you do inside an app, "
                    + "it has no internet permission of its own, and usage is only handed to the PayPlan website in your browser when you press Show my results.", 15, Color.LTGRAY);
            text("1. Press the button below.\n2. Choose PayPlan Usage.\n3. Turn on \"Permit usage access\".\n4. Press Back.", 15, Color.WHITE);
            button("I agree, open Usage Access settings", openSettings);
            return;
        }
        read();
        if (dates.isEmpty() && pastFrom == 0) {
            text("Android has no full day of usage to show yet. Use your phone and come back tomorrow.", 15, Color.LTGRAY);
            return;
        }
        String intro = "";
        if (!dates.isEmpty()) intro += "Day by day: " + dates.get(0) + " to " + dates.get(dates.size() - 1) + " (today is not over yet).\n";
        if (pastFrom > 0) intro += "Past totals: since " + UsageCalculator.day(pastFrom) + ".\n";
        text(intro + "Tick only your subscription apps, then press Show my results.", 14, Color.LTGRAY);
        button("Show my results", new View.OnClickListener() {
            public void onClick(View v) {
                if (chosen.isEmpty()) {
                    Toast.makeText(MainActivity.this, "Tick at least one app first", Toast.LENGTH_LONG).show();
                    return;
                }
                showResults();
            }
        });
        button("Save CSV file (backup)", new View.OnClickListener() {
            public void onClick(View v) {
                if (chosen.isEmpty()) {
                    Toast.makeText(MainActivity.this, "Tick at least one app first", Toast.LENGTH_LONG).show();
                    return;
                }
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType("text/csv");
                save.putExtra(Intent.EXTRA_TITLE, "payplan-usage-" + UsageCalculator.day(System.currentTimeMillis()) + ".csv");
                startActivityForResult(save, SAVE);
            }
        });
        for (final String[] app : apps) {
            long total = 0;
            int used = 0;
            String last = "not used";
            for (String day : dates) {
                long m = usage.minutes(app[0], day);
                total += m;
                if (m > 0) {
                    used++;
                    last = day;
                }
            }
            CheckBox box = new CheckBox(this);
            box.setTextColor(Color.WHITE);
            String line = app[1] + "\nRecent: " + time(total) + ", " + used + " day(s), last: " + last;
            if (pastFrom > 0) line += "\nPast total: " + time(pastMinutes(app[0]));
            box.setText(line);
            box.setPadding(8, 14, 0, 14);
            box.setChecked(chosen.contains(app[0]));
            box.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
                public void onCheckedChanged(CompoundButton b, boolean on) {
                    if (on) chosen.add(app[0]);
                    else chosen.remove(app[0]);
                    prefs.edit().putStringSet("apps", new HashSet<String>(chosen)).apply();
                }
            });
            box.setBackground(MainActivity.this.box(Color.parseColor("#0a0a0a"), Color.parseColor("#333333")));
            box.setPadding(12, 18, 12, 18);
            page.addView(box, spaced());
        }
        button("Turn off usage access", openSettings);
    }

    private static String time(long minutes) {
        return (minutes / 60) + " h " + (minutes % 60) + " min";
    }

    private long pastMinutes(String app) {
        Long ms = past.get(app);
        return ms == null ? 0 : Math.round(ms / 60000.0);
    }

    /* Android also keeps older use as weekly and monthly totals. Take whichever goes back further. */
    private void readPast(UsageStatsManager manager, long now) {
        pastFrom = 0;
        past = new HashMap<String, Long>();
        long since = now - 180L * 24 * 60 * 60 * 1000;
        for (int interval : new int[] {UsageStatsManager.INTERVAL_WEEKLY, UsageStatsManager.INTERVAL_MONTHLY}) {
            List<UsageStats> list = manager.queryUsageStats(interval, since, now);
            if (list == null || list.isEmpty()) continue;
            long first = now;
            Map<String, Long> sums = new HashMap<String, Long>();
            for (UsageStats stats : list) {
                first = Math.min(first, stats.getFirstTimeStamp());
                Long old = sums.get(stats.getPackageName());
                sums.put(stats.getPackageName(), (old == null ? 0 : old) + stats.getTotalTimeInForeground());
            }
            if (first > 0 && (pastFrom == 0 || first < pastFrom)) {
                pastFrom = first;
                past = sums;
            }
        }
    }

    private void read() {
        long now = System.currentTimeMillis();
        Calendar from = Calendar.getInstance();
        from.add(Calendar.DAY_OF_MONTH, -30);
        UsageStatsManager manager = (UsageStatsManager) getSystemService("usagestats");
        UsageEvents events = manager.queryEvents(from.getTimeInMillis(), now);
        usage = new UsageCalculator();
        UsageEvents.Event event = new UsageEvents.Event();
        long first = 0;
        while (events != null && events.hasNextEvent()) {
            events.getNextEvent(event);
            if (first == 0) first = event.getTimeStamp();
            usage.event(event.getTimeStamp(), event.getPackageName(), String.valueOf(event.getClassName()), event.getEventType());
        }
        usage.finish(now);
        readPast(manager, now);

        // The oldest day is usually cut off, so start from the day after it.
        dates.clear();
        if (first > 0) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(first);
            c.set(Calendar.HOUR_OF_DAY, 12);
            c.add(Calendar.DAY_OF_MONTH, 1);
            String today = UsageCalculator.day(now);
            while (UsageCalculator.day(c.getTimeInMillis()).compareTo(today) <= 0) {
                dates.add(UsageCalculator.day(c.getTimeInMillis()));
                c.add(Calendar.DAY_OF_MONTH, 1);
            }
        }

        apps.clear();
        PackageManager pm = getPackageManager();
        Set<String> seen = new HashSet<String>();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String id = info.activityInfo.packageName;
            if (!id.equals(getPackageName()) && seen.add(id)) {
                apps.add(new String[] {id, info.activityInfo.applicationInfo.loadLabel(pm).toString()});
            }
        }
        Collections.sort(apps, new Comparator<String[]>() {
            public int compare(String[] a, String[] b) {
                return a[1].compareToIgnoreCase(b[1]);
            }
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != SAVE || result != RESULT_OK || data == null || data.getData() == null) return;
        read();
        try {
            Uri uri = data.getData();
            OutputStream out = getContentResolver().openOutputStream(uri);
            out.write(csv().getBytes("UTF-8"));
            out.close();
            Toast.makeText(this, "Saved. Import this file on PayPlan's Usage Analytics page.", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this, "Could not save the file: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }
}
