// Encode one US game module with the archive's 11-bit distance and 4-bit length.
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <iterator>
#include <vector>

struct Writer {
    uint32_t word = 0;
    int used = 0;
    void flush() {
        for (int shift = 24; shift >= 0; shift -= 8)
            std::cout.put(static_cast<char>(word >> shift));
        used = 0;
        word = 0;
    }
    void put(unsigned value, int bits) {
        // The decoder takes the high part first when a field crosses a word boundary.
        int rest = std::max(0, used + bits - 32);
        word |= (value >> rest) << used;
        used += bits - rest;
        if (used == 32) flush();
        if (rest) put(value & ((1u << rest) - 1), rest);
    }
};

int main() {
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) < 0 || _setmode(_fileno(stdout), _O_BINARY) < 0) return 1;
#endif
    std::vector<uint8_t> data(std::istreambuf_iterator<char>(std::cin), {});
    if (data.size() != 0x2220f8) return 1;
    const int n = static_cast<int>(data.size());
    std::vector<int> best(n+1), prev(n,-1), last(65536,-1), length(n,1), distance(n);
    for (int i = 0; i+1 < n; ++i) {
        auto& head = last[(data[i] << 8) | data[i+1]];
        prev[i] = head;
        head = i;
    }
    for (int i = n-1; i >= 0; --i) {
        best[i] = 9 + best[i+1];
        int longest = 1;
        const int limit = std::min(17,n-i);
        for (int j = prev[i]; j >= 0 && i-j <= 2048 && longest < limit; j = prev[j]) {
            int size = 2;
            while (size < limit && data[i+size] == data[j+size]) ++size;
            for (int k = longest+1; k <= size; ++k) {
                if (16 + best[i+k] < best[i]) {
                    best[i] = 16 + best[i+k];
                    length[i] = k;
                    distance[i] = i-j;
                }
            }
            longest = std::max(longest, size);
        }
    }
    Writer out;
    for (int i = 0; i < n; i += length[i]) {
        if (length[i] == 1) {
            out.put(1,1);
            out.put(data[i],8);
        } else {
            out.put(0,1);
            out.put(distance[i]-1,11);
            out.put(length[i]-2,4);
        }
    }
    if (out.used) out.flush();
    return std::cout ? 0 : 1;
}
