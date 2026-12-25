$(document).ready(function() {
    // the most recent first, or the other way round
    $("#time").click(function() {
        var url = new URL(location.href);
        url.searchParams.set("asc", url.searchParams.get("asc") === "1" ? "0" : "1");
        url.searchParams.delete("page");
        location.replace(url);
    });
    $("#center_col").on("click", ".unbookmark", function() {
        var me = $(this);
        var tog = function(d) {
            if (d.status === "ok") {
                $("#" + me.data("refto")).hide();
            }
        };
        N.json[$("#center_col").data("type")].unbookmarkPost({
            hpid: $(this).data("hpid")
        }, function(d) {
            tog(d);
        });
    });
    $("#footersearch").on("submit", function(e) {
        e.preventDefault();
        // the search keeps the other choices of the page, from its first page
        var url = new URL(location.href);
        url.searchParams.set("q", $(this).find("input[name=q]").val());
        url.searchParams.delete("page");
        location.href = url;
    });
});
