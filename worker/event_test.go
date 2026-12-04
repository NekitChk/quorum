package main

import "testing"

func TestResponseEnvelope(t *testing.T) {
    const id = "c115863c-56eb-46b3-a308-21be1650a06f"
    cases := []struct { event Event; ok bool }{
        {Event{"response.submitted", 1, id, id}, true},
        {Event{"other", 1, id, id}, false},
        {Event{"response.submitted", 2, id, id}, false},
        {Event{"response.submitted", 1, "", id}, false},
        {Event{"response.submitted", 1, id, "bad"}, false},
    }
    for _, c := range cases {
        if got := valid(c.event); got != c.ok { t.Errorf("valid(%+v) = %t; want %t", c.event, got, c.ok) }
    }
}
