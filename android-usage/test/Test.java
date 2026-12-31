import com.payplan.usage.UsageCalculator;
import java.util.Calendar;

public class Test {
    static long at(int day, int h, int m) { Calendar c = Calendar.getInstance(); c.clear(); c.set(2026, 11, day, h, m); return c.getTimeInMillis(); }
    static void check(long got, long want, String what) { if (got != want) throw new AssertionError(what + ": " + got + " not " + want); System.out.println("ok " + what); }
    public static void main(String[] args) {
        UsageCalculator u = new UsageCalculator();
        u.event(at(1, 10, 0), "n", "A", 1);
        u.event(at(1, 10, 10), "n", "B", 1);
        u.event(at(1, 10, 10), "n", "A", 2);
        u.event(at(1, 10, 30), "n", "B", 2);
        u.event(at(1, 10, 30), "n", "B", 23);
        check(u.minutes("n", "2026-12-01"), 30, "two screens of one app counted once");
        u.event(at(1, 23, 50), "n", "A", 1);
        u.event(at(2, 0, 20), null, "", 16);
        check(u.minutes("n", "2026-12-01"), 40, "before midnight");
        check(u.minutes("n", "2026-12-02"), 20, "after midnight, ended by screen off");
        u.event(at(2, 9, 0), "s", "A", 2);
        check(u.minutes("s", "2026-12-02"), 0, "pause without start ignored");
        u.event(at(2, 9, 0), "s", "A", 1);
        u.finish(at(2, 9, 5));
        check(u.minutes("s", "2026-12-02"), 5, "still open at the end");
    }
}
