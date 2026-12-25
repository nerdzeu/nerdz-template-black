$(document).ready(function() {
    $("#footersearch").on("submit", function(e) {
        e.preventDefault();
        // the search keeps the other choices of the page, from its first page
        var url = new URL(location.href);
        url.searchParams.set("q", $(this).find("input[name=q]").val());
        url.searchParams.delete("page");
        location.href = url;
    });
});
